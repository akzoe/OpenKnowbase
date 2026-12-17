import { reportTransactionFailure } from '@/packages/telemetry/events'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { checkoutOffer, createOrder } from '@/packages/payments/orders'
import { normalizePhone } from '@/packages/identity/addresses'
import { redirectToAirwallex } from '@/packages/payments/start'
import { paymentProvider, notePath, paymentUrl } from '@/packages/payments/status'
import { localDate, money, OrderFrame, type Query } from '../../payment/flow'
import { SubmitOrder } from '../../payment/SubmitOrder'
import styles from '../../payment/payment.module.css'

export const metadata = { title: 'Confirm order', robots: { index: false } }

export default async function CheckoutPage({ params, searchParams }: {
  params: Promise<{ knowledgeBaseId: string }>
  searchParams: Promise<Query>
}) {
  const { knowledgeBaseId } = await params
  if (!/^[1-9]\d{0,14}$/.test(knowledgeBaseId)) notFound()
  const baseId = Number(knowledgeBaseId)
  const [query, user, offer] = await Promise.all([searchParams, viewer(), checkoutOffer(baseId)])
  const profile = `/kb-profile/${baseId}`
  const returnTo = notePath(query.returnTo)
  const options = [
    { days: 30, price: offer?.price30 ?? 0 },
    { days: 365, price: offer?.price365 ?? 0 },
  ].filter(({ price }) => Number.isSafeInteger(price) && price > 0)

  const provider = paymentProvider()
  if (!offer || !options.length || !provider || offer.canSell === 0) {
    return (
      <OrderFrame step={0} title="Subscriptions unavailable">
        <p>{!provider ? 'Payments are unavailable.' : offer?.canSell === 0 ? 'The creator has yet to confirm payment terms. Subscriptions are unavailable.' : 'This knowledge base has no subscription options available.'}</p>
        <Link className="btn secondary" href="/">Browse other knowledge bases</Link>
      </OrderFrame>
    )
  }

  const selected = options.find(({ days }) => String(days) === query.termDays) ?? options[0]
  const buyerId = user?.id ?? null
  const versionId = offer.versionId
  // Next seals these values into this form's action. Only the choice, consent
  // and guest phone are read from browser input. Each distinct form is a new intent.
  const reference = crypto.randomUUID().replaceAll('-', '')
  const current = new URLSearchParams({ termDays: String(selected.days) })
  if (returnTo) current.set('returnTo', returnTo)
  const checkout = `/checkout/${baseId}?${current}`
  const login = `/login?returnTo=${encodeURIComponent(checkout)}`
  const register = `/login?mode=register&returnTo=${encodeURIComponent(checkout)}`
  const airwallex = provider === 'airwallex'

  if (airwallex && !user) {
    return (
      <OrderFrame step={1} title="Sign in to subscribe">
        <div className={styles.product}>
          <h2>{offer.title}</h2>
          <p>{options.map(({ days, price }) => `${days} days ${money(price)}`).join(' · ')}</p>
        </div>
        <p>New here? Register first. After payment, sign in with the same account on any device to keep reading.</p>
        <div className="row">
          <Link className="btn" href={register}>Register</Link>
          <Link className="btn secondary" href={login}>Sign in</Link>
          <Link prefetch={false} href={returnTo || profile}>Go back</Link>
        </div>
      </OrderFrame>
    )
  }

  async function submit(data: FormData) {
    'use server'
    if (provider !== paymentProvider()) redirect(checkout)
    if (airwallex && !(await viewer())) redirect(login)
    const term = data.get('termDays')
    const phone = normalizePhone(data.get('phone'))
    if (data.get('consent') !== 'yes' || (term !== '30' && term !== '365')) {
      redirect(`${checkout}&error=terms`)
    }
    if (!buyerId && !phone) redirect(`${checkout}&error=phone`)
    try {
      await createOrder({ reference, baseId, versionId, buyerId, phone, termDays: Number(term), consent: true })
    } catch {
      reportTransactionFailure('create', reference)
      redirect(`${checkout}&error=order`)
    }
    if (airwallex) return redirectToAirwallex(reference, returnTo)
    redirect(paymentUrl('qr', reference, returnTo))
  }

  return (
    <OrderFrame step={1} title="Confirm order">
      <div className={styles.product}>
        <h2>{offer.title}</h2>
        <p className="muted">
          {offer.renewAt ? `Your new term is expected to start on ${localDate(offer.renewAt)}.` : 'Read subscriber notes in this knowledge base throughout the selected term.'}
          Pay once with no automatic renewal. Access starts when payment is confirmed. You can request a full refund. Your statutory rights are unaffected.
        </p>
      </div>
      <form action={submit} className="stack">
        <fieldset className={styles.terms} aria-describedby={query.error === 'terms' ? 'order-error' : undefined}>
          <legend>Choose a subscription term (required)</legend>
          <div className={styles.choices}>
            {options.map(({ days, price }) => (
              <label className={styles.choice} key={days} htmlFor={`term-${days}`}>
                <input type="radio" id={`term-${days}`} name="termDays" value={days}
                  defaultChecked={selected.days === days} required />
                <span>{days} days</span>
                <strong>{money(price)}</strong>
              </label>
            ))}
          </div>
        </fieldset>
        {user ? (
          <p>Subscription account {user.phone?.replace(/^\+86(\d{3})\d{4}/, '$1****') || user.displayName || 'Current account'}</p>
        ) : (
          <div className="field">
            <label htmlFor="buyer-phone">Phone number (required)</label>
            <input type="tel" id="buyer-phone" name="phone" autoComplete="tel" inputMode="tel"
              required maxLength={32} placeholder="11-digit mainland China phone number"
              aria-invalid={query.error === 'phone'}
              aria-describedby={query.error === 'phone' ? 'phone-help phone-error' : 'phone-help'} />
            {query.error === 'phone' && (
              <p className="error" role="alert" id="phone-error">Enter an 11-digit mainland China phone number.</p>
            )}
            <p className="muted" id="phone-help">
              Your subscription will be linked to this number. Guests can read in this browser after payment. You can also{' '}
              <Link href={login}>Sign in</Link> or <Link href={register}>Register</Link>. In preview, use 13800000099 to try setting a password.
            </p>
          </div>
        )}
        <p className="notice">{airwallex
          ? 'Continue to Airwallex to pay. Once payment succeeds, sign in with this account to read.'
          : 'This preview uses simulated payments. You won’t be charged.'}</p>
        <div className={styles.consent}>
          <input id="consent" type="checkbox" name="consent" value="yes" required
            aria-describedby={query.error === 'terms' ? 'order-error' : undefined} />
          <div>
            <label htmlFor="consent">I’ve read and agree to the following (required)</label>
            <Link href="/legal/terms" target="_blank">Terms of Service</Link>
            <Link href="/legal/privacy" target="_blank">Privacy Policy</Link>
            <Link href="/legal/payment" target="_blank">Payment and Refund Policy</Link>
          </div>
        </div>
        {query.error && query.error !== 'phone' && (
          <p className="error" role="alert" id="order-error">
            {query.error === 'terms' ? 'Select a subscription term and accept the agreements.' : 'Couldn’t submit the order. Check your subscription details and try again.'}
          </p>
        )}
        <div className="row">
          <SubmitOrder label={airwallex ? 'Place order and pay with Airwallex' : 'Place order'} />
          <Link className="btn secondary" prefetch={false} href={returnTo || profile}>Go back</Link>
        </div>
      </form>
    </OrderFrame>
  )
}
