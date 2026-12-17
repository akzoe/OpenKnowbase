import 'server-only'
import { AirwallexError, check, identifier, record, requireConfig } from '@/packages/airwallex/lib/client'

export async function verifyEvent(raw: Uint8Array, timestamp: string, signature: string) {
  const { secret, account } = requireConfig()
  check(/^\d{13}$/.test(timestamp) && Math.abs(Date.now() - Number(timestamp)) <= 300_000 &&
    /^[0-9a-fA-F]{64}$/.test(signature), 'invalid_event')
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const payload = new Uint8Array(timestamp.length + raw.length)
  payload.set(encoder.encode(timestamp))
  payload.set(raw, timestamp.length)
  const digest = Uint8Array.from(signature.match(/../g)!, byte => parseInt(byte, 16))
  check(await crypto.subtle.verify('HMAC', key, digest, payload), 'invalid_event')
  let event: unknown
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw new AirwallexError('invalid_event')
  }
  check(record(event) && identifier(event.id, 'evt_') && typeof event.name === 'string' &&
    (!event.account_id || event.account_id === account), 'invalid_event')
  const { id, name: type } = event
  const session = type.startsWith('checkout_session.')
  const intent = type.startsWith('payment_intent.')
  if (!session && !intent && !type.startsWith('refund.')) return { id, type, objectId: '', reference: null }
  check(record(event.data) && record(event.data.object), 'invalid_event')
  const object = event.data.object
  check(identifier(object.id, session ? 'bco_' : intent ? 'int_' : 'rfd_') &&
    (object.account_id == null || object.account_id === account) &&
    (event.account_id === account || (session && object.account_id === account)), 'invalid_event')
  const reference = intent ? object.merchant_order_id : record(object.metadata) && object.metadata.reference
  if (session && record(object.payment_intent_data)) {
    check(object.payment_intent_data.merchant_order_id === reference, 'invalid_event')
  }
  return { id, type, objectId: object.id, reference: typeof reference === 'string' ? reference : null }
}
