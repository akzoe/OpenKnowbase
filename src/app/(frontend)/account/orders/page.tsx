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

export const metadata = { title: '我的订单', robots: { index: false } }

const path = '/account/orders'
const filters = { all: '全部', ...orderStatuses }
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
          <p className={styles.kicker}>读者账户</p>
          <h1>我的订单</h1>
        </div>
        <p className={cn('muted', styles.headNote)}>共 {pagination.total} 笔 · 北京时间</p>
      </header>
      <div className={styles.orderNav}>
        <AccountNav current="orders" />
        <Link href="/support">查看售后与举报记录</Link>
      </div>
      {query.result === 'error' && (
        <p className="error" role="alert">未能取消订单，请核对最新的支付状态后重试。</p>
      )}
      {query.result === 'cancelled' && <p className="notice" role="status">订单已取消。</p>}
      {query.result === 'invalid-refund' && (
        <p className="error" role="alert">请核对订单号，并填写 1 至 500 字的退款原因。</p>
      )}
      {query.result === 'refund-error' && (
        <p className="error" role="alert">未能确认申请结果。请先查看订单的退款进度，再决定是否重试。</p>
      )}
      {query.result === 'requested' && <p className="notice" role="status">退款申请已提交。</p>}
      <nav aria-label="按订单状态筛选" className={styles.filters}>
        {(Object.keys(filters) as Filter[]).map((key) => (
          <Link key={key} href={ordersHref(key)} aria-current={filter === key ? 'page' : undefined}>
            {filters[key]}
          </Link>
        ))}
      </nav>
      {!orders.length && (
        <section className={cn(styles.empty, 'stack')}>
          <p className={styles.kicker}>订单记录</p>
          <h2>{filter === 'all' ? '还没有订单' : '此状态下还没有订单'}</h2>
          <div className="row">
            {filter === 'all' ? (
              <Link className="btn primary" href="/#explore">浏览知识库</Link>
            ) : (
              <Link className="btn secondary" href={path}>查看全部订单</Link>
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
                <caption className={styles.srOnly}>订单 {order.reference} 明细</caption>
                <tbody>
                  <tr>
                    <th scope="row">订阅方案</th>
                    <td>
                      {order.termDays} 天 · <strong>{price(order.amount)}</strong>
                      {order.provider === 'sandbox' && ' · 模拟支付'}
                      {order.provider === 'airwallex' && ' · Airwallex'}
                      {order.provider === 'stripe' && ' · Stripe（历史订单）'}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">订单号</th>
                    <td className={styles.reference}><code>{order.reference}</code></td>
                  </tr>
                  <tr>
                    <th scope="row">下单时间</th>
                    <td><time dateTime={order.createdAt}>{beijingTime(order.createdAt)}</time></td>
                  </tr>
                  {order.paidAt && (
                    <tr>
                      <th scope="row">支付时间</th>
                      <td><time dateTime={order.paidAt}>{beijingTime(order.paidAt)}</time></td>
                    </tr>
                  )}
                  {order.refund && (
                    <>
                      <tr>
                        <th scope="row">退款进度</th>
                        <td>
                          <strong>{refundStatuses[order.refund.status]}</strong>
                          {['requested', 'processing', 'failed'].includes(order.refund.status) &&
                            '。退款成功前，本单的阅读权限按原期限保留。'}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">申请原因</th>
                        <td>{order.refund.reason}</td>
                      </tr>
                      {order.refund.reviewNote && (
                        <tr>
                          <th scope="row">审核意见</th>
                          <td>{order.refund.reviewNote}</td>
                        </tr>
                      )}
                    </>
                  )}
                </tbody>
              </table>
              <Link prefetch={false} href={`/support?order=${encodeURIComponent(order.reference)}`}>订单售后与申诉</Link>
              {order.provider === 'stripe' && <p>旧渠道订单如需核账或退款，请提交售后申请。</p>}
              {order.status === 'pending' && order.provider !== 'stripe' && (
                <div className={styles.orderActions}>
                  {order.canContinuePay ? (
                    <Link className="btn" prefetch={false} href={`/payment/qr?order=${encodeURIComponent(order.reference)}`}>
                      继续支付
                    </Link>
                  ) : <p className="muted">此订阅选项暂不可支付。</p>}
                  <form action={cancel}>
                    <input type="hidden" name="reference" value={order.reference} />
                    <CancelOrderButton title={order.title} />
                  </form>
                </div>
              )}
              {order.status === 'paid' && (
                <div className={styles.orderActions}>
                  <Link className="btn secondary" href={`/account/library#base-${order.baseId}`}>在我的知识库查看</Link>
                  {order.paidAt && (!order.refund || order.refund.status === 'rejected') &&
                    (order.provider === 'airwallex' || (order.provider === 'sandbox' && sandboxEnabled())) && (
                      <details className={styles.refund}>
                        <summary id={`refund-${order.id}`}>
                          {order.refund ? '重新申请退款' : '申请退款'}<span className="disclosure-icon" aria-hidden="true" />
                        </summary>
                        <form action={applyForRefund} className={styles.refundForm} aria-labelledby={`refund-${order.id}`}>
                          <input type="hidden" name="reference" value={order.reference} />
                          <p id={`refund-help-${order.id}`}>
                            申请退回 {price(order.amount)}。退款成功后，平台将收回这笔订单的阅读权限。
                          </p>
                          <label className="field" htmlFor={`refund-reason-${order.id}`}>退款原因（必填）
                            <textarea id={`refund-reason-${order.id}`} name="reason" rows={3} required
                              maxLength={500} aria-describedby={`refund-help-${order.id}`} />
                          </label>
                          <ConfirmSubmit
                            className="btn danger" danger
                            title="确认提交退款申请？"
                            description={`将申请退回 ${price(order.amount)}。退款成功后，平台将收回这笔订单的阅读权限。`}
                            confirmLabel="确定申请"
                          >
                            提交退款申请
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
        <nav aria-label="订单翻页" className={cn('row', styles.pager)}>
          {pagination.hasPrevious && <Link className="btn secondary" href={ordersHref(filter, page - 1)}>上一页</Link>}
          <span>第 {page} 页，共 {pagination.totalPages} 页</span>
          {pagination.hasNext && <Link className="btn secondary" href={ordersHref(filter, page + 1)}>下一页</Link>}
        </nav>
      )}
    </main>
  )
}
