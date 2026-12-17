import 'server-only'
import {
  airwallexGet, check, cnyCents, identifier, post, record, requireConfig, type Fields,
} from '@/lib/airwallex-client'

export { AirwallexError, airwallexEnabled, airwallexGet, airwallexMode, cnyCents } from '@/lib/airwallex-client'
export { verifyEvent } from '@/lib/airwallex-events'

export function airwallexScope() {
  const { mode, account } = requireConfig()
  return `${mode}:${account}`
}

const sessions = '/api/v1/checkout/checkout_sessions'
const refunds = '/api/v1/pa/refunds'
type Payment = { reference: string; amount: number; paymentIntent: string }

function validReference(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

function checkOrder({ reference, amount }: Omit<Payment, 'paymentIntent'>) {
  check(validReference(reference) && Number.isSafeInteger(amount) && amount > 0 &&
    Math.round(amount / 100 * 100) === amount, 'invalid_input')
}

function checkPayment(input: Payment) {
  checkOrder(input)
  check(identifier(input.paymentIntent, 'int_'), 'invalid_input')
}

function hostedUrl(value: unknown) {
  check(typeof value === 'string' && URL.canParse(value))
  const url = new URL(value)
  const allowed = url.origin === 'https://checkout.airwallex.com' ||
    (requireConfig().mode === 'demo' && url.origin === 'https://checkout.sandbox.airwallex.com')
  check(allowed && !url.username && !url.password && url.pathname === '/pay' && !!url.searchParams.get('s'))
  return url.href
}

function readSession(data: Fields) {
  const { account } = requireConfig()
  const { id, metadata, status, payment_intent_data: intent, payment_intent_id: paymentIntent } = data
  check(identifier(id, 'bco_') && data.account_id === account && data.mode === 'PAYMENT' &&
    data.ui_mode === 'HOSTED' && data.currency === 'CNY' && record(metadata) && validReference(metadata.reference) &&
    record(intent) && intent.merchant_order_id === metadata.reference && typeof metadata.amount === 'string' &&
    /^[1-9]\d*$/.test(metadata.amount) && Number.isSafeInteger(Number(metadata.amount)))
  check(status === 'COMPLETED' ? identifier(paymentIntent, 'int_') :
    (status === 'ACTIVE' || status === 'CANCELLED' || status === 'EXPIRED') && paymentIntent == null)
  return {
    id, reference: metadata.reference, amount: Number(metadata.amount), currency: data.currency, status,
    paymentIntent: typeof paymentIntent === 'string' ? paymentIntent : null,
    url: status === 'ACTIVE' ? hostedUrl(data.url) : null,
  }
}

export async function createSession(input: { reference: string; amount: number; title: string }) {
  const { reference, amount, title } = input
  checkOrder(input)
  check(title.trim(), 'invalid_input')
  const { origin, account } = requireConfig()
  const returnUrl = `${origin}/payment/qr?reference=${reference}`
  const data = await post(`${sessions}/create`, {
    request_id: `okb-checkout-${reference}`, account_id: account, mode: 'PAYMENT', ui_mode: 'HOSTED',
    currency: 'CNY', success_url: returnUrl, back_url: returnUrl, locale: 'en',
    metadata: { reference, amount: String(amount) }, payment_intent_data: { merchant_order_id: reference },
    line_items: [{ quantity: 1, price: {
      currency: 'CNY', pricing_model: 'PER_UNIT', unit_amount: amount / 100, product: { name: title },
    } }],
  })
  const session = readSession(data)
  check(session.url && session.reference === reference && session.amount === amount)
  return { id: session.id, url: session.url }
}

export async function getSession(id: string) {
  check(identifier(id, 'bco_'), 'invalid_input')
  const session = readSession(await airwallexGet(`${sessions}/${id}`))
  check(session.id === id)
  return session
}

export async function findSession(reference: string, startedAt: string) {
  const time = Date.parse(startedAt)
  check(validReference(reference) && Number.isFinite(time), 'invalid_input')
  const query = new URLSearchParams({
    account_id: requireConfig().account, page_size: '100',
    from_created_at: new Date(time - 300_000).toISOString(), to_created_at: new Date(time + 300_000).toISOString(),
  })
  let found: string | null = null
  for (let page = 0; page < 5; page++) {
    const data = await airwallexGet(`${sessions}?${query}`)
    check(Array.isArray(data.items))
    for (const row of data.items) {
      check(record(row))
      if (!record(row.metadata) || row.metadata.reference !== reference) continue
      check(!found)
      found = readSession(row).id
    }
    if (data.page_after == null) return found
    check(typeof data.page_after === 'string' && data.page_after.length > 0)
    query.set('page', data.page_after)
  }
  check(false)
}

export async function getPaymentStatus(input: Payment) {
  checkPayment(input)
  const data = await airwallexGet(`/api/v1/pa/payment_intents/${input.paymentIntent}`)
  check(data.id === input.paymentIntent && data.merchant_order_id === input.reference && data.currency === 'CNY' &&
    cnyCents(data.amount) === input.amount && typeof data.status === 'string' &&
    ['REQUIRES_PAYMENT_METHOD', 'REQUIRES_CUSTOMER_ACTION', 'REQUIRES_CAPTURE', 'PENDING', 'PENDING_REVIEW',
      'CANCELLED', 'SUCCEEDED'].includes(data.status))
  if (data.status === 'SUCCEEDED' && data.captured_amount != null) check(cnyCents(data.captured_amount) === input.amount)
  return data.status
}

export async function cancelSession(id: string) {
  check(identifier(id, 'bco_'), 'invalid_input')
  const data = await post(`${sessions}/${id}/cancel`)
  check(data.id === id && data.account_id === requireConfig().account && data.status === 'CANCELLED')
}

function readRefund(data: Fields) {
  const { id, metadata, payment_intent_id: paymentIntent, status } = data
  check(identifier(id, 'rfd_') && identifier(paymentIntent, 'int_') && record(metadata) &&
    validReference(metadata.reference) && data.request_id === `okb-refund-${metadata.reference}` &&
    data.currency === 'CNY' && typeof status === 'string' && ['RECEIVED', 'ACCEPTED', 'SETTLED', 'FAILED'].includes(status))
  const amount = cnyCents(data.amount)
  check(amount > 0)
  return { id, reference: metadata.reference, amount, paymentIntent, currency: data.currency, status }
}

function matchingRefund(input: Payment, data: Fields) {
  const refund = readRefund(data)
  check(refund.paymentIntent === input.paymentIntent && refund.reference === input.reference && refund.amount === input.amount)
  return refund
}

export async function findRefund(input: Payment) {
  checkPayment(input)
  const data = await airwallexGet(`${refunds}?payment_intent_id=${input.paymentIntent}&page_size=2`)
  check(data.has_more === false && Array.isArray(data.items) && data.items.length <= 1)
  if (!data.items.length) return null
  check(record(data.items[0]))
  return matchingRefund(input, data.items[0])
}

export async function createRefund(input: Payment) {
  checkPayment(input)
  const { reference, amount, paymentIntent } = input
  return matchingRefund(input, await post(`${refunds}/create`, {
    request_id: `okb-refund-${reference}`, amount: amount / 100,
    payment_intent_id: paymentIntent, metadata: { reference }, reason: 'Customer requested full refund',
  }))
}

export async function getRefund(id: string) {
  check(identifier(id, 'rfd_'), 'invalid_input')
  const refund = readRefund(await airwallexGet(`${refunds}/${id}`))
  check(refund.id === id)
  return refund
}
