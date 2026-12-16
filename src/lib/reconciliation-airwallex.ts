import 'server-only'
import { z } from 'zod'
import { airwallexGet, airwallexMode, airwallexScope } from '@/lib/airwallex'

const pageLimit = 50
const dayMs = 86_400_000
const beijing = 8 * 3_600_000

export function lastClosedDay() {
  return new Date(Date.now() + beijing - dayMs).toISOString().slice(0, 10)
}

export function period(day: string) {
  if (!z.iso.date().safeParse(day).success || day < '2010-01-01' || day > lastClosedDay()) return null
  const start = Date.parse(day) - beijing
  return { day, start: start / 1000, end: (start + dayMs) / 1000 }
}

const currency = z.string().regex(/^[A-Z]{3}$/)
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/)
const timestamp = z.string().transform(value => value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  .pipe(z.iso.datetime({ offset: true })).transform(value => Date.parse(value) / 1000).pipe(z.number())
const settlement = z.object({
  settlement_id: identifier, currency, status: z.literal('SETTLED'), amount: z.number(),
  settled_at: z.union([timestamp, z.iso.date()]),
})
const record = z.object({
  account_id: identifier, settlement_batch_id: identifier, transaction_id: identifier,
  transaction_type: z.string().regex(/^[A-Za-z ]{1,80}$/), created_at: timestamp, settled_at: timestamp,
  settlement_currency: currency, gross_amount: z.number(), fees: z.number(), taxes_on_fees: z.number(), net_amount: z.number(),
  source_entity: z.string().regex(/^[A-Za-z ]{1,80}$/).nullish(), source_id: identifier.nullish(),
  payment_intent_id: identifier.nullish(), order_id: z.string().nullish(),
  transaction_currency: currency.nullish(), transaction_amount: z.number().nullish(),
})
const settlements = z.object({ has_more: z.boolean(), items: z.array(settlement).max(100) })
const records = z.object({
  has_more: z.boolean(), items: z.array(record).min(1).max(50), page_after: z.string().max(2048).nullish(),
})

export function reconciliationConfig() {
  const mode = airwallexMode()
  const account = process.env.AIRWALLEX_ACCOUNT_ID?.trim()
  const currencies = process.env.AIRWALLEX_SETTLEMENT_CURRENCIES?.split(',').map(code => code.trim())
  if (!mode || !account || !currencies || currencies.length > pageLimit ||
    new Set(currencies).size !== currencies.length || currencies.some(code => !currency.safeParse(code).success)) return null
  return { mode: mode === 'prod' ? 'live' as const : 'test' as const, account, scope: airwallexScope(), currencies }
}

type Config = NonNullable<ReturnType<typeof reconciliationConfig>>
type Period = NonNullable<ReturnType<typeof period>>

const scales = new Map<string, number>()
function minorUnits(value: number, code: string) {
  let scale = scales.get(code)
  if (scale === undefined) {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits
    if (digits === undefined) throw new Error('Unknown currency precision')
    scale = 10 ** digits
    scales.set(code, scale)
  }
  const amount = Math.round(value * scale)
  if (!Number.isSafeInteger(amount) || amount / scale !== value) throw new Error('Invalid amount')
  return amount
}

function normalize(row: z.infer<typeof record>, range: Period, account: string, batch: z.infer<typeof settlement>) {
  if (row.account_id !== account || row.settlement_batch_id !== batch.settlement_id || row.settlement_currency !== batch.currency ||
    row.settled_at < range.start || row.settled_at >= range.end) throw new Error('Invalid settlement scope')
  const type = row.transaction_type
  const kind = type === 'Payment' ? 'payment' as const : type === 'Refund' ? 'refund' as const : 'other' as const
  const source = row.source_entity
  const code = row.settlement_currency
  return {
    id: row.transaction_id, type, kind, created: row.created_at, settledAt: row.settled_at, batch: row.settlement_batch_id,
    status: 'SETTLED', currency: code.toLowerCase(), amount: minorUnits(row.gross_amount, code),
    fee: -minorUnits(row.fees, code), tax: -minorUnits(row.taxes_on_fees, code), net: minorUnits(row.net_amount, code),
    sourceId: row.source_id ?? null, intent: row.payment_intent_id ?? null,
    reference: row.order_id && /^[0-9a-f]{32}$/.test(row.order_id) ? row.order_id : null,
    sourceCurrency: row.transaction_currency?.toLowerCase() ?? null,
    sourceAmount: row.transaction_amount != null && row.transaction_currency
      ? minorUnits(row.transaction_amount, row.transaction_currency) : null,
    sourceStatus: source ?? null,
    confirmed: /^int_.+/.test(row.payment_intent_id ?? '') && (kind === 'payment'
      ? source === 'Payment Attempt' && /^att_.+/.test(row.source_id ?? '')
      : kind === 'refund' && source === 'Refund' && /^rfd_.+/.test(row.source_id ?? '')),
    duplicate: false,
  }
}

export type BalanceEntry = ReturnType<typeof normalize>

export async function airwallexStatement(range: Period, config: Config) {
  let pages = 0
  const entries = new Map<string, BalanceEntry>()
  const batches = new Set<string>()
  function get(path: string, params: URLSearchParams) {
    if (++pages > pageLimit) throw new Error('Statement too large')
    return airwallexGet(`/api/v1/pa/${path}?${params}`)
  }

  async function readBatch(batch: z.infer<typeof settlement>) {
    const params = new URLSearchParams({ settlement_id: batch.settlement_id, page_size: '50' })
    const cursors = new Set<string>()
    let net = 0
    for (;;) {
      const result = records.parse(await get('settlement_records', params))
      for (const row of result.items) {
        const entry = normalize(row, range, config.account, batch)
        const previous = entries.get(entry.id)
        if (previous) {
          if (JSON.stringify({ ...previous, duplicate: false }) !== JSON.stringify(entry)) throw new Error('Conflicting transaction')
          previous.duplicate = true
        } else {
          entries.set(entry.id, entry)
          net += entry.net
          if (!Number.isSafeInteger(net)) throw new Error('Invalid total')
        }
      }
      if (!result.has_more) break
      const cursor = result.page_after
      if (!cursor || cursors.has(cursor)) throw new Error('Invalid cursor')
      cursors.add(cursor)
      params.set('page', cursor)
    }
    if (net !== minorUnits(batch.amount, batch.currency)) throw new Error('Incomplete settlement')
  }

  for (const code of config.currencies) {
    const params = new URLSearchParams({
      currency: code, status: 'SETTLED', page_size: '100',
      from_settled_at: new Date(range.start * 1000).toISOString(),
      to_settled_at: new Date(range.end * 1000 - 1).toISOString(),
    })
    for (let page = 0; ; page++) {
      params.set('page_num', String(page))
      const result = settlements.parse(await get('financial/settlements', params))
      for (const batch of result.items) {
        const at = batch.settled_at
        if (batch.currency !== code || batches.has(batch.settlement_id) ||
          (typeof at === 'number' && (at < range.start || at >= range.end))) throw new Error('Invalid settlement')
        batches.add(batch.settlement_id)
        await readBatch(batch)
      }
      if (!result.has_more) break
      if (!result.items.length) throw new Error('Incomplete list')
    }
  }
  return { pages, entries: [...entries.values()] }
}
