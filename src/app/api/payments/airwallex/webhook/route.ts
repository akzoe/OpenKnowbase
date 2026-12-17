import { airwallexEnabled, verifyEvent } from '@/packages/airwallex'
import { processAirwallexEvent } from '@/packages/payments/process'

const maxBytes = 1024 * 1024

export async function POST(request: Request) {
  if (!airwallexEnabled()) return new Response(null, { status: 503 })
  if (Number(request.headers.get('content-length')) > maxBytes) return new Response(null, { status: 413 })
  const reader = request.body?.getReader()
  if (!reader) return new Response(null, { status: 400 })
  let notification
  try {
    const raw = new Uint8Array(maxBytes)
    let length = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (length + value.byteLength > maxBytes) {
        await reader.cancel()
        return new Response(null, { status: 413 })
      }
      raw.set(value, length)
      length += value.byteLength
    }
    notification = await verifyEvent(raw.subarray(0, length), request.headers.get('x-timestamp') ?? '',
      request.headers.get('x-signature') ?? '')
  } catch {
    console.warn('payment.invalid_notification')
    return new Response(null, { status: 400 })
  }
  try {
    await processAirwallexEvent(notification)
    return new Response(null, { status: 200 })
  } catch {
    console.error('payment.notification_failed', notification.id)
    return new Response(null, { status: 503 })
  }
}
