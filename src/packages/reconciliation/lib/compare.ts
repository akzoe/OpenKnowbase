import type { BalanceEntry, period } from '@/packages/reconciliation/lib/channel'

type Order = {
  reference: string
  amount: number
  status: string
  paidAt: string | null
  refundedAt: string | null
  intent: string | null
  refundId: string | null
  refundStatus: string | null
}

type Kind = BalanceEntry['kind']
export type Comparison = {
  kind: Kind
  entry: BalanceEntry | null
  order: Order | null
  issues: string[]
}

function sum(a: number, b: number) {
  const value = a + b
  if (!Number.isSafeInteger(value)) throw new Error('Invalid total')
  return value
}

function duplicates(entries: BalanceEntry[]) {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const row of entries) {
    if (row.kind === 'other') continue
    for (const id of [row.intent, row.sourceId, row.reference]) {
      if (!id) continue
      const key = `${row.kind}:${id}`
      if (seen.has(key)) repeated.add(key)
      seen.add(key)
    }
  }
  return repeated
}

export function compareStatement(range: NonNullable<ReturnType<typeof period>>, entries: BalanceEntry[], orders: Order[]) {
  const byRef = new Map(orders.map(o => [o.reference, o]))
  const byIntent = new Map(orders.map(o => [o.intent, o]))
  const byRefund = new Map(orders.map(o => [o.refundId, o]))
  const repeated = duplicates(entries)
  const covered = new Set<string>()
  const rows: Comparison[] = []
  const balances = new Map<string, { currency: string; payments: number; refunds: number; other: number; fees: number; taxes: number; net: number }>()
  const local = { payments: 0, refunds: 0, count: 0 }
  const inDay = (time: string | null) => {
    const seconds = time ? Date.parse(time) / 1000 : NaN
    return seconds >= range.start && seconds < range.end
  }

  for (const entry of entries) {
    const { kind, amount, currency, fee, tax, net, intent, reference, sourceId } = entry
    const issues: string[] = []
    const total = balances.get(currency) ?? { currency, payments: 0, refunds: 0, other: 0, fees: 0, taxes: 0, net: 0 }
    const field = kind === 'payment' ? 'payments' : kind === 'refund' ? 'refunds' : 'other'
    total[field] = sum(total[field], amount)
    total.fees = sum(total.fees, fee)
    total.taxes = sum(total.taxes, tax)
    total.net = sum(total.net, net)
    balances.set(currency, total)
    if (entry.duplicate) issues.push('账单流水号重复，已去重')
    if (sum(sum(amount, -fee), -tax) !== net) issues.push('毛额扣除手续费和税费后与净额不符')
    if (kind === 'other') {
      issues.push('其他资金变动，需人工核实')
      rows.push({ kind, entry, order: null, issues })
      continue
    }

    const refund = kind === 'refund'
    const order = (refund && sourceId && byRefund.get(sourceId)) || (intent && byIntent.get(intent)) ||
      (reference && byRef.get(reference)) || null
    if ([intent, reference, sourceId].some(id => id && repeated.has(`${kind}:${id}`))) {
      issues.push(refund ? '同一订单多笔退款' : '同一订单多笔支付')
    }
    if (!entry.confirmed) issues.push('渠道来源信息缺失或类型不符')
    if (entry.sourceCurrency !== 'cny') issues.push('原交易币种与人民币不符')
    if (currency !== entry.sourceCurrency) issues.push('结算币种不同，需核实换汇')
    if ((refund ? -amount : amount) <= 0 || (currency === entry.sourceCurrency &&
      (refund ? -amount : amount) !== entry.sourceAmount)) issues.push('账单金额与原交易不符')
    if (!order) issues.push('本地未找到对应商户的空中云汇订单')
    else {
      covered.add(`${kind}:${order.reference}`)
      if (order.reference !== reference) issues.push('渠道订单号缺失或不符')
      if (!intent || intent !== order.intent) issues.push('支付编号缺失或不符')
      if (refund && (!sourceId || sourceId !== order.refundId)) issues.push('退款编号缺失或不符')
      if (entry.sourceAmount !== order.amount) issues.push('原交易金额与订单不符')
      const time = refund ? order.refundedAt : order.paidAt
      const confirmed = refund ? order.status === 'refunded' && order.refundStatus === 'succeeded'
        : order.status === 'paid' || order.status === 'refunded'
      if (!confirmed || !time) issues.push(refund ? '本地退款未确认' : '本地支付未确认')
      else if (!inDay(time)) issues.push('本地确认与渠道结算跨日')
    }
    rows.push({ kind, order, entry, issues })
  }
  for (const order of orders) {
    for (const kind of ['payment', 'refund'] as const) {
      const refund = kind === 'refund'
      if (!inDay(refund ? order.refundedAt : order.paidAt)) continue
      if (refund) local.refunds = sum(local.refunds, -order.amount)
      else local.payments = sum(local.payments, order.amount)
      local.count++
      if (!covered.has(`${kind}:${order.reference}`)) {
        rows.push({ kind, order, entry: null, issues: [refund ? '当日结算未见本地退款' : '当日结算未见本地支付'] })
      }
    }
  }
  return {
    rows,
    summary: {
      local, balances: [...balances.values()], transactions: entries.length,
      differences: rows.filter(row => row.issues.length).length, count: rows.length,
    },
  }
}
