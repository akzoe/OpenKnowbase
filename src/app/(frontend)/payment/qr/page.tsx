import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { buyerReceipt, cancelOrder, confirmSandboxOrder, sandboxEnabled } from '@/lib/commerce'
import { money, notePath, OrderFrame, paymentUrl, type Query, Unavailable } from '../flow'
import { SubmitOrder } from '../SubmitOrder'
import styles from '../payment.module.css'

export const metadata = { title: '订单支付', robots: { index: false } }

export default async function PaymentPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const reference = typeof query.order === 'string' ? query.order : ''
  const returnTo = notePath(query.returnTo)
  const order = await buyerReceipt(reference)
  if (!order) return <Unavailable />
  const success = paymentUrl('success', reference, returnTo)
  const payment = paymentUrl('qr', reference, returnTo)
  if (order.status === 'paid') redirect(success)
  if (order.status !== 'pending') {
    return (
      <OrderFrame step={0} title={order.status === 'cancelled' ? '订单已取消' : '订单已退款'}>
        <p>{order.title} · {order.termDays} 天</p>
        <div className="row">
          <Link className="btn" href={`/kb-profile/${order.baseId}`}>返回知识库</Link>
          <Link className="btn secondary" href="/orders/lookup">查询订单</Link>
        </div>
      </OrderFrame>
    )
  }

  async function pay() {
    'use server'
    try {
      await confirmSandboxOrder(reference)
    } catch {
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
      redirect(`${payment}&error=cancel`)
    }
    revalidatePath('/account/orders')
    redirect(user ? '/account/orders' : payment)
  }

  const available = sandboxEnabled() && order.provider === 'sandbox'
  return (
    <OrderFrame step={2} title="订单支付">
      <div className={styles.product}>
        <h2>{order.title}</h2>
        <p>{order.termDays} 天 · 一次付费，到期不自动续费</p>
        <p className={styles.amount}>{money(order.amount)}</p>
        <p className="muted">订单号　{reference}</p>
      </div>
      {query.error && (
        <p className="error" role="alert">
          {query.error === 'cancel' ? '未能取消，请刷新查看订单状态。' : '暂时无法支付，请返回知识库确认最新订阅选项。'}
        </p>
      )}
      <p className="notice">
        {available ? '预览环境 · 本次模拟支付仅用于体验阅读流程，不会实际扣款。' : '支付服务暂未开放。'}
      </p>
      <div className="row">
        {available && (
          <form action={pay} aria-label="模拟支付">
            <SubmitOrder label={`确认模拟支付 ${money(order.amount)}`} primary />
          </form>
        )}
        <form action={cancel} aria-label="取消订单">
          <SubmitOrder label="取消订单" secondary />
        </form>
        <Link href={`/kb-profile/${order.baseId}`}>返回知识库</Link>
      </div>
    </OrderFrame>
  )
}
