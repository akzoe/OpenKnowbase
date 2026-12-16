import { reportTransactionFailure } from '@/lib/transaction-log'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { listNotes } from '@/lib/catalog'
import { buyerReceipt } from '@/lib/commerce'
import { orderReference, notePath, paymentUrl } from '../receipt'
import { localDate, money, OrderFrame, type Query, Unavailable } from '../flow'
import styles from '../payment.module.css'

export const metadata = { title: '支付结果', robots: { index: false } }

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
  const channel = order.provider === 'airwallex' ? 'Airwallex 支付' : 'Stripe 历史支付'
  const returnTo = notePath(query.returnTo) ||
    (!sandbox ? notePath((await cookies()).get(`okb-note-${reference}`)?.value) : '')

  const user = await viewer()
  const notes = returnTo ? await listNotes(order.baseId) : []
  const destination = notes.some(({ id }) => `/kb-note/${id}` === returnTo)
    ? returnTo : `/kb-profile/${order.baseId}`
  return (
    <OrderFrame step={3} title="支付成功">
      <div className={styles.product}>
        <h2>{order.title}</h2>
        <p>{sandbox ? '模拟支付' : channel} {money(order.amount)} · {order.termDays} 天{sandbox && ' · 未实际扣款'}</p>
        {user && <p>{localDate(order.startsAt)} 至 {localDate(order.endsAt)}（北京时间）</p>}
        <p className="muted">订单号　{order.reference}</p>
      </div>
      {!user && (
        <p className="notice">
          本次购买的阅读凭证保存在当前浏览器。清除浏览器数据或更换设备后，需要登录购买账户。
        </p>
      )}
      <div className="row">
        <Link className="btn primary" href={destination} prefetch={false}>开始阅读</Link>
        {user ? (
          <Link className="btn secondary" href="/account/library">我的知识库</Link>
        ) : (
          <Link className="btn secondary" href={`/recover?intent=setup&returnTo=${encodeURIComponent(destination)}`}>
            设置密码
          </Link>
        )}
      </div>
    </OrderFrame>
  )
}
