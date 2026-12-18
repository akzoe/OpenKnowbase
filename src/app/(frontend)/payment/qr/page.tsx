import { reportTransactionFailure } from '@/packages/telemetry/events'
import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { cancelOrder, confirmSandboxOrder } from '@/packages/payments/orders'
import { redirectToAirwallex } from '@/packages/payments/start'
import { checkPayment, orderReference, paymentProvider, notePath, paymentUrl } from '@/packages/payments/status'
import { CancelOrderButton, money, OrderFrame, type Query, Unavailable } from '../flow'
import { SubmitOrder } from '../SubmitOrder'
import styles from '../payment.module.css'

export const metadata = { title: 'Order payment', robots: { index: false } }

export default async function PaymentPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const reference = orderReference(query.reference, query.order)
  const returnTo = notePath(query.returnTo)
  const success = paymentUrl('success', reference, returnTo)
  const payment = paymentUrl('qr', reference, returnTo)
  const receipt = await checkPayment(reference).catch(() => {
    reportTransactionFailure('query', reference)
    return null
  })
  if (!receipt) return <Unavailable retry={payment} />
  const { order, uncertain, payable } = receipt
  if (!order) return <Unavailable loginTo={reference && !(await viewer()) ? payment : undefined} />
  if (order.status === 'paid') {
    if (!order.startsAt || !order.endsAt) return <Unavailable retry={payment} />
    redirect(success)
  }
  if (order.status !== 'pending') {
    return (
      <OrderFrame step={0} title={order.status === 'cancelled' ? 'Order canceled' : 'Order refunded'}>
        <p>{order.title} · {order.termDays} days</p>
        <div className="row">
          <Link className="btn" href={`/kb-profile/${order.baseId}`}>Back to knowledge base</Link>
          <Link className="btn secondary" href="/orders/lookup">Find orders</Link>
        </div>
      </OrderFrame>
    )
  }

  const airwallex = order.provider === 'airwallex'
  const available = !uncertain && payable && order.provider === paymentProvider()

  async function pay() {
    'use server'
    if (airwallex) return redirectToAirwallex(reference, returnTo)
    try {
      await confirmSandboxOrder(reference)
    } catch {
      reportTransactionFailure('confirm', reference)
      redirect(`${payment}&error=payment`)
    }
    revalidatePath('/account/library')
    revalidatePath('/account/orders')
    redirect(success)
  }

  async function cancel() {
    'use server'
    const user = await viewer()
    try {
      await cancelOrder(reference)
    } catch {
      reportTransactionFailure('cancel', reference)
      redirect(`${payment}&error=cancel`)
    }
    revalidatePath('/account/orders')
    redirect(user ? '/account/orders' : payment)
  }

  return (
    <OrderFrame step={2} title="Order payment">
      <div className={styles.product}>
        <h2>{order.title}</h2>
        <p>{order.termDays} days · One payment, no automatic renewal</p>
        <p className={styles.amount}>{money(order.amount)}</p>
        <p className="muted">Order number {reference}</p>
      </div>
      {uncertain ? (
        <p className="error" role="alert">Couldn’t confirm payment. Check this order again later. Do not pay again.</p>
      ) : query.error ? (
        <p className="error" role="alert">
          {query.error === 'cancel' ? 'Couldn’t cancel. Refresh to check the order status.' : airwallex
            ? 'Couldn’t open the payment page. Your order is saved. Check the payment result first.'
            : 'Payment unavailable. Check the latest subscription options on the knowledge base page.'}
        </p>
      ) : null}
      {!uncertain && (
        <p className="notice">
          {!available ? (payable ? 'Payments are unavailable.' : 'Payment isn’t confirmed yet. If you paid, check again later. Do not pay twice.') : airwallex
            ? 'Payment isn’t confirmed yet. If you paid, check again later. Do not pay twice.'
            : 'Preview · This simulated payment lets you try reading without a real charge.'}
        </p>
      )}
      <div className="row">
        {order.provider === 'stripe' && <Link href={`/support?order=${reference}`}>Contact support about a legacy order</Link>}
        {airwallex && <a className="btn secondary" href={payment}>Check again</a>}
        {available && (
          <form action={pay} aria-label={airwallex ? 'Airwallex payment' : 'Demo payment'}>
            <SubmitOrder label={`${airwallex ? 'Pay with Airwallex' : 'Confirm demo payment'} ${money(order.amount)}`} />
          </form>
        )}
        {available && (
          <form action={cancel} aria-label="Cancel order">
            <CancelOrderButton title={order.title} />
          </form>
        )}
        <Link href={`/kb-profile/${order.baseId}`}>Back to knowledge base</Link>
      </div>
    </OrderFrame>
  )
}
