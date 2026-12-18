import { reportTransactionFailure } from '@/packages/telemetry/events'
import 'server-only'
import { buyerReceipt, sandboxEnabled } from '@/packages/payments/orders'
import { airwallexEnabled } from '@/packages/airwallex'

export function paymentProvider() {
  return airwallexEnabled() ? 'airwallex' : sandboxEnabled() ? 'sandbox' : null
}

export function notePath(input: unknown) {
  return typeof input === 'string' && /^\/kb-note\/[1-9]\d{0,14}$/.test(input) ? input : ''
}

export function paymentUrl(step: 'qr' | 'success', reference: string, returnTo: string) {
  const query = new URLSearchParams({ order: reference })
  if (notePath(returnTo)) query.set('returnTo', returnTo)
  return `/payment/${step}?${query}`
}

export function orderReference(...values: unknown[]) {
  const refs = values.filter(value => value != null)
  const [value] = refs
  return refs.length === 1 && typeof value === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(value.trim())
    ? value.trim() : ''
}

export async function checkPayment(reference: string) {
  const order = reference ? await buyerReceipt(reference) : null
  if (order?.provider !== 'airwallex' || order.status !== 'pending') return { order, uncertain: false, payable: order?.status === 'pending' }
  if (!airwallexEnabled()) {
    reportTransactionFailure('configuration', reference)
    return { order, uncertain: true, payable: false }
  }

  let uncertain = false
  let payable = true
  try {
    const { syncBuyerPayment } = await import('@/packages/payments/process')
    payable = (await syncBuyerPayment(reference))?.payable ?? true
  } catch {
    reportTransactionFailure('query', reference)
    uncertain = true
    payable = false
  }
  const current = await buyerReceipt(reference)
  return { order: current, uncertain: uncertain && current?.status === 'pending', payable }
}
