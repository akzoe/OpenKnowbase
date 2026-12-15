import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { orderStatuses, parseOrderPage, readerOrders } from '@/lib/account-orders'
import { requireUser } from '@/lib/auth'
import { cancelOrder } from '@/lib/commerce'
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

function ordersHref(filter: Filter, page = 1) {
  const params = new URLSearchParams()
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

  return (
    <main className="wrap page stack">
      <h1>我的订单</h1>
      <AccountNav current="orders" />
      {query.result === 'error' && (
        <p className="error" role="alert">未能取消订单，请核对最新的支付状态后重试。</p>
      )}
      {query.result === 'cancelled' && <p className="notice" role="status">订单已取消。</p>}
      <div className={styles.heading}>
        <nav aria-label="按订单状态筛选" className={styles.filters}>
          {(Object.keys(filters) as Filter[]).map((key) => (
            <Link key={key} href={ordersHref(key)} aria-current={filter === key ? 'page' : undefined}>
              {filters[key]}
            </Link>
          ))}
        </nav>
        <span className="muted">共 {pagination.total} 笔 · 北京时间</span>
      </div>
      {!orders.length && (
        <section className="panel stack">
          <h2>{filter === 'all' ? '还没有订单' : '此状态下还没有订单'}</h2>
          <div className="row">
            {filter === 'all' ? (
              <Link className="btn" href="/#explore">浏览知识库</Link>
            ) : (
              <Link className="btn secondary" href={path}>查看全部订单</Link>
            )}
          </div>
        </section>
      )}
      {orders.map((order) => (
        <article className={`panel ${styles.card}`} key={order.id}>
          <div className={styles.heading}>
            <h2>{order.title}</h2>
            <span className={styles.state} data-state={order.status}>{orderStatuses[order.status]}</span>
          </div>
          <div className={styles.heading}>
            <p>{order.termDays} 天 · <strong>{price(order.amount)}</strong>
              {order.provider === 'sandbox' && ' · 模拟支付'}
            </p>
            <p className={styles.reference}>订单号 <code>{order.reference}</code></p>
          </div>
          <div className="row muted">
            <span>下单时间 <time dateTime={order.createdAt}>{beijingTime(order.createdAt)}</time></span>
            {order.paidAt && <span>支付时间 <time dateTime={order.paidAt}>{beijingTime(order.paidAt)}</time></span>}
          </div>
          {order.status === 'pending' && (
            <div className={styles.actions}>
              {order.canContinuePay ? (
                <Link className="btn" prefetch={false} href={`/payment/qr?order=${encodeURIComponent(order.reference)}`}>
                  继续支付
                </Link>
              ) : <p className="muted">此订阅选项暂不可支付。</p>}
              <details className={styles.cancel}>
                <summary>取消订单</summary>
                <form action={cancel} className="row">
                  <input type="hidden" name="reference" value={order.reference} />
                  <p>取消后若要订阅，需要重新下单。</p>
                  <button className="btn secondary" type="submit">确认取消</button>
                </form>
              </details>
            </div>
          )}
          {order.status === 'paid' && (
            <div className="row">
              <Link className="btn secondary" href={`/account/library#base-${order.baseId}`}>在书架查看</Link>
            </div>
          )}
        </article>
      ))}
      {pagination.totalPages > 1 && (
        <nav aria-label="订单翻页" className="row">
          {pagination.hasPrevious && <Link className="btn secondary" href={ordersHref(filter, page - 1)}>上一页</Link>}
          <span>第 {page} 页，共 {pagination.totalPages} 页</span>
          {pagination.hasNext && <Link className="btn secondary" href={ordersHref(filter, page + 1)}>下一页</Link>}
        </nav>
      )}
    </main>
  )
}
