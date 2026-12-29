import 'server-only'
import { redirect } from 'next/navigation'
import { beginPayment } from './lib/payment'
import { paymentUrl } from './status'

export async function redirectToAirwallex(reference: string, returnTo: string) {
  const result = await beginPayment(reference, returnTo)
  if (result.checkout) redirect(result.paymentUrl)
  redirect(`${paymentUrl('qr', reference, returnTo)}&error=payment`)
}
