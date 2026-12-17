import { reportTransactionFailure } from '@/packages/telemetry/events'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { listNotes } from '@/packages/reading/catalog'
import { buyerReceipt } from '@/packages/payments/orders'
import { orderReference, notePath, paymentUrl } from '@/packages/payments/status'
import { localDate, money, OrderFrame, type Query, Unavailable } from '../flow'
import styles from '../payment.module.css'

export const metadata = { title: 'Payment result', robots: { index: false } }

export default async function SuccessPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const reference = orderReference(query.reference, query.order)
  if (!reference) return <Unavailable />
  const payment = paymentUrl('qr', reference, notePath(query.returnTo))
  const order = await buyerReceipt(reference).catch(() => {
    reportTransactionFailure('receipt', reference)
    return undefined
  })
  if (order === undefined) return <Unavailable retry={payment} />
  if (!order) return <Unavailable loginTo={await viewer() ? undefined : payment} />
  if (order.status !== 'paid') redirect(payment)
  if (!order.startsAt || !order.endsAt) return <Unavailable retry={payment} />

  const sandbox = order.provider === 'sandbox'
  const channel = order.provider === 'airwallex' ? 'Airwallex payment' : 'Legacy Stripe payment'
  const returnTo = notePath(query.returnTo) ||
    (!sandbox ? notePath((await cookies()).get(`okb-note-${reference}`)?.value) : '')

  const user = await viewer()
  const notes = returnTo ? await listNotes(order.baseId) : []
  const destination = notes.some(({ id }) => `/kb-note/${id}` === returnTo)
    ? returnTo : `/kb-profile/${order.baseId}`
  return (
    <OrderFrame step={3} title="Payment successful">
      <div className={styles.product}>
        <h2>{order.title}</h2>
        <p>{sandbox ? 'Demo payment' : channel} {money(order.amount)} · {order.termDays} days{sandbox && ' · No charge made'}</p>
        {user && <p>{localDate(order.startsAt)} through {localDate(order.endsAt)} (Beijing time)</p>}
        <p className="muted">Order number {order.reference}</p>
      </div>
      {!user && (
        <p className="notice">
          Your reading receipt is stored in this browser. After clearing browser data or changing devices, sign in to the purchasing account.
        </p>
      )}
      <div className="row">
        <Link className="btn" href={destination} prefetch={false}>Start reading</Link>
        {user ? (
          <Link className="btn secondary" href="/account/library">My library</Link>
        ) : (
          <Link className="btn secondary" href={`/recover?intent=setup&returnTo=${encodeURIComponent(destination)}`}>
            Set password
          </Link>
        )}
      </div>
    </OrderFrame>
  )
}
