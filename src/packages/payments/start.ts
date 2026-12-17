import { reportTransactionFailure } from '@/packages/telemetry/events'
import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { siteOrigin } from '@/packages/http/origin'
import { startCheckout } from '@/packages/payments/process'
import { checkPayment, paymentProvider, paymentUrl } from '@/packages/payments/status'

export async function beginPayment(reference: string, returnTo = '') {
  const payment = paymentUrl('qr', reference, returnTo)
  try {
    const { order, uncertain } = await checkPayment(reference)
    if (!order) return { status: 401, error: 'You don’t have access to this order' }
    const checkout = { orderNumber: reference, provider: order.provider }
    if (order.status === 'paid' && order.startsAt && order.endsAt) {
      return { checkout, paymentUrl: paymentUrl('success', reference, returnTo) }
    }
    if (uncertain || order.status !== 'pending' || order.provider !== paymentProvider()) {
      return { status: uncertain ? 503 : 409, error: 'Check the original order', paymentUrl: payment }
    }
    if (order.provider === 'sandbox') return { checkout, paymentUrl: payment }
    const url = await startCheckout(reference)
    if (returnTo) {
      const jar = await cookies()
      jar.set(`okb-note-${reference}`, returnTo, {
        path: '/payment/success', maxAge: 86400, httpOnly: true, sameSite: 'lax',
        secure: siteOrigin()?.startsWith('https://'),
      })
    }
    return { checkout, paymentUrl: url }
  } catch {
    reportTransactionFailure('start', reference)
    return { status: 503, error: 'Payment unavailable. Check the original order before placing another.', paymentUrl: payment }
  }
}

export async function redirectToAirwallex(reference: string, returnTo: string) {
  const result = await beginPayment(reference, returnTo)
  if (result.checkout) redirect(result.paymentUrl)
  redirect(`${paymentUrl('qr', reference, returnTo)}&error=payment`)
}
