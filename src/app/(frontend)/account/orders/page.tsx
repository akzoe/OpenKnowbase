import { reportTransactionFailure } from '@/lib/transaction-log'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { orderStatuses, parseOrderPage, readerOrders } from '@/lib/account-orders'
import { requireUser } from '@/lib/auth'
import { cancelOrder, sandboxEnabled } from '@/lib/commerce'
import { buyerRefunds, requestRefund } from '@/lib/transactions'
import { CancelOrderButton } from '../../payment/flow'
import { refundStatuses } from './refund-status'
import { AccountNav } from '../AccountNav'
import { beijingTime, price } from '../format'
import styles from '../account.module.css'

export const metadata = { title: 'My orders', robots: { index: false } }

const path = '/account/orders'
const filters = { all: 'All', ...orderStatuses }
type Filter = keyof typeof filters

function isFilter(value: unknown): value is Filter {
  return typeof value === 'string' && Object.hasOwn(filters, value)
}

function ordersHref(filter: Filter, page = 1, result?: string) {
  const params = new URLSearchParams()
  if (result) params.set('result', result)
  if (filter !== 'all') params.set('status', filter)
  if (page > 1) params.set('page', String(page))
  return params.size ? `${path}?${params}` : path
}

async function cancel(form: FormData) {
  'use server'
  await requireUser(path)
  const reference = form.get('reference')
  if (typeof reference !== 'string' || !reference || reference.length > 128) {
    redirect(`${path}?result=error`)
  }
  try {
    await cancelOrder(reference)
  } catch {
    reportTransactionFailure('cancel', reference)
    redirect(`${path}?result=error`)
  }
  revalidatePath(path)
  revalidatePath('/payment/qr')
  redirect(`${path}?result=cancelled`)
}

export default async function OrdersPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = await searchParams
  const page = parseOrderPage(query.page) ?? 1
  const filter = isFilter(query.status) ? query.status : 'all'
  const user = await requireUser(ordersHref(filter, page))
  const { orders, pagination } = await readerOrders(user.id, page, filter === 'all' ? undefined : filter)
  if (page > pagination.totalPages) redirect(ordersHref(filter, pagination.totalPages))
  const refunds = await buyerRefunds(orders.map((order) => order.reference))
  const rows = orders.map((order) => ({ ...order, refund: refunds.get(order.reference) }))

  async function applyForRefund(form: FormData) {
    'use server'
    await requireUser(ordersHref(filter, page))
    const reference = form.get('reference')
    const reason = form.get('reason')
    if (typeof reference !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(reference) ||
        typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
      redirect(ordersHref(filter, page, 'invalid-refund'))
    }
    try {
      await requestRefund(reference, reason.trim())
    } catch {
      reportTransactionFailure('refund_request', reference)
      redirect(ordersHref(filter, page, 'refund-error'))
    }
    revalidatePath(path)
    revalidatePath('/admin/orders')
    redirect(ordersHref(filter, page, 'requested'))
  }

  return (
    <main className={cn('wrap page', styles.shell, 'stack')}>
      <header className={styles.pageHead}>
        <div>
          <p className={styles.kicker}>Reader account</p>
          <h1>My orders</h1>
        </div>
        <p className={cn('muted', styles.headNote)}>{pagination.total} {pagination.total === 1 ? 'order' : 'orders'} · Beijing time</p>
      </header>
      <div className={styles.orderNav}>
        <AccountNav current="orders" />
        <Link href="/support">View support requests and reports</Link>
      </div>
      {query.result === 'error' && (
        <p className="error" role="alert">Couldn’t cancel this order. Check the payment status and try again.</p>
      )}
      {query.result === 'cancelled' && <p className="notice" role="status">Order canceled.</p>}
      {query.result === 'invalid-refund' && (
        <p className="error" role="alert">Check the order number and enter a refund reason of 1–500 characters.</p>
      )}
      {query.result === 'refund-error' && (
        <p className="error" role="alert">We couldn’t confirm your request. Check the refund status before trying again.</p>
      )}
      {query.result === 'requested' && <p className="notice" role="status">Refund request submitted.</p>}
      <nav aria-label="Filter by order status" className={styles.filters}>
        {(Object.keys(filters) as Filter[]).map((key) => (
          <Link key={key} href={ordersHref(key)} aria-current={filter === key ? 'page' : undefined}>
            {filters[key]}
          </Link>
        ))}
      </nav>
      {!orders.length && (
        <section className={cn(styles.empty, 'stack')}>
          <p className={styles.kicker}>Order history</p>
          <h2>{filter === 'all' ? 'No orders yet' : 'No orders with this status'}</h2>
          <div className="row">
            {filter === 'all' ? (
              <Link className="btn primary" href="/#explore">Browse knowledge bases</Link>
            ) : (
              <Link className="btn secondary" href={path}>View all orders</Link>
            )}
          </div>
        </section>
      )}
      {orders.length > 0 && (
        <div className={styles.orders}>
          {rows.map((order) => (
            <article className={styles.order} key={order.id}>
              <div className={styles.orderHead}>
                <h2>{order.title}</h2>
                <span className={styles.state} data-state={order.status}>{orderStatuses[order.status]}</span>
              </div>
              <table className={styles.facts}>
                <caption className={styles.srOnly}>Order {order.reference} Details</caption>
                <tbody>
                  <tr>
                    <th scope="row">Subscription plan</th>
                    <td>
                      {order.termDays} days · <strong>{price(order.amount)}</strong>
                      {order.provider === 'sandbox' && ' · Demo payment'}
                      {order.provider === 'airwallex' && ' · Airwallex'}
                      {order.provider === 'stripe' && ' · Stripe (legacy order)'}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Order number</th>
                    <td className={styles.reference}><code>{order.reference}</code></td>
                  </tr>
                  <tr>
                    <th scope="row">Ordered</th>
                    <td><time dateTime={order.createdAt}>{beijingTime(order.createdAt)}</time></td>
                  </tr>
                  {order.paidAt && (
                    <tr>
                      <th scope="row">Paid</th>
                      <td><time dateTime={order.paidAt}>{beijingTime(order.paidAt)}</time></td>
                    </tr>
                  )}
                  {order.refund && (
                    <>
                      <tr>
                        <th scope="row">Refund status</th>
                        <td>
                          <strong>{refundStatuses[order.refund.status]}</strong>
                          {['requested', 'processing', 'failed'].includes(order.refund.status) &&
                            '. Your access remains valid for the original term until the refund succeeds.'}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Reason for request</th>
                        <td>{order.refund.reason}</td>
                      </tr>
                      {order.refund.reviewNote && (
                        <tr>
                          <th scope="row">Review comments</th>
                          <td>{order.refund.reviewNote}</td>
                        </tr>
                      )}
                    </>
                  )}
                </tbody>
              </table>
              <Link prefetch={false} href={`/support?order=${encodeURIComponent(order.reference)}`}>Order support and appeals</Link>
              {order.provider === 'stripe' && <p>For help verifying or refunding a legacy order, submit a support request.</p>}
              {order.status === 'pending' && order.provider !== 'stripe' && (
                <div className={styles.orderActions}>
                  {order.canContinuePay ? (
                    <Link className="btn" prefetch={false} href={`/payment/qr?order=${encodeURIComponent(order.reference)}`}>
                      Continue payment
                    </Link>
                  ) : <p className="muted">This subscription option is unavailable for payment.</p>}
                  <form action={cancel}>
                    <input type="hidden" name="reference" value={order.reference} />
                    <CancelOrderButton title={order.title} />
                  </form>
                </div>
              )}
              {order.status === 'paid' && (
                <div className={styles.orderActions}>
                  <Link className="btn secondary" href={`/account/library#base-${order.baseId}`}>View in My library</Link>
                  {order.paidAt && (!order.refund || order.refund.status === 'rejected') &&
                    (order.provider === 'airwallex' || (order.provider === 'sandbox' && sandboxEnabled())) && (
                      <details className={styles.refund}>
                        <summary id={`refund-${order.id}`}>
                          {order.refund ? 'Request another refund' : 'Request refund'}<span className="disclosure-icon" aria-hidden="true" />
                        </summary>
                        <form action={applyForRefund} className={styles.refundForm} aria-labelledby={`refund-${order.id}`}>
                          <input type="hidden" name="reference" value={order.reference} />
                          <p id={`refund-help-${order.id}`}>
                            Request a refund of {price(order.amount)}. Once refunded, this order will no longer grant reading access.
                          </p>
                          <label className="field" htmlFor={`refund-reason-${order.id}`}>Refund reason (required)
                            <textarea id={`refund-reason-${order.id}`} name="reason" rows={3} required
                              maxLength={500} aria-describedby={`refund-help-${order.id}`} />
                          </label>
                          <ConfirmSubmit
                            className="btn danger" danger
                            title="Submit refund request?"
                            description={`You’re requesting a refund of ${price(order.amount)}. Once refunded, this order will no longer grant reading access.`}
                            confirmLabel="Confirm request"
                          >
                            Submit refund request
                          </ConfirmSubmit>
                        </form>
                      </details>
                    )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {pagination.totalPages > 1 && (
        <nav aria-label="Order pagination" className={cn('row', styles.pager)}>
          {pagination.hasPrevious && <Link className="btn secondary" href={ordersHref(filter, page - 1)}>Previous</Link>}
          <span>Page {page} of {pagination.totalPages}</span>
          {pagination.hasNext && <Link className="btn secondary" href={ordersHref(filter, page + 1)}>Next</Link>}
        </nav>
      )}
    </main>
  )
}
