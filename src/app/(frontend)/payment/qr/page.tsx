import { reportTransactionFailure } from '@/lib/transaction-log'
import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { cancelOrder, confirmSandboxOrder } from '@/lib/commerce'
import { redirectToAirwallex } from '../start'
import { checkPayment, orderReference, paymentProvider, notePath, paymentUrl } from '../receipt'
import { CancelOrderButton, money, OrderFrame, type Query, Unavailable } from '../flow'
import { SubmitOrder } from '../SubmitOrder'
import styles from '../payment.module.css'

export const metadata = { title: '订单支付', robots: { index: false } }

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
  const { order, uncertain } = receipt
  if (!order) return <Unavailable loginTo={reference && !(await viewer()) ? payment : undefined} />
  if (order.status === 'paid') {
    if (!order.startsAt || !order.endsAt) return <Unavailable retry={payment} />
    redirect(success)
  }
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

  const airwallex = order.provider === 'airwallex'
  const available = !uncertain && order.provider === paymentProvider()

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
    <OrderFrame step={2} title="订单支付">
      <div className={styles.product}>
        <h2>{order.title}</h2>
        <p>{order.termDays} 天 · 一次付费，到期不自动续费</p>
        <p className={styles.amount}>{money(order.amount)}</p>
        <p className="muted">订单号　{reference}</p>
      </div>
      {uncertain ? (
        <p className="error" role="alert">暂时无法确认支付结果。请勿重复付款，稍后重新查询此订单。</p>
      ) : query.error ? (
        <p className="error" role="alert">
          {query.error === 'cancel' ? '未能取消，请刷新查看订单状态。' : airwallex
            ? '暂时无法打开支付页面。订单已保留，请先核对支付结果。'
            : '暂时无法支付，请返回知识库确认最新订阅选项。'}
        </p>
      ) : null}
      {!uncertain && (
        <p className="notice">
          {!available ? '支付服务暂未开放。' : airwallex
            ? '还未收到付款确认。如已付款，请稍后重新查询，勿重复支付。'
            : '预览环境 · 本次模拟支付仅用于体验阅读流程，不会实际扣款。'}
        </p>
      )}
      <div className="row">
        {order.provider === 'stripe' && <Link href={`/support?order=${reference}`}>联系售后核对历史订单</Link>}
        {airwallex && <a className="btn secondary" href={payment}>重新查询</a>}
        {available && (
          <form action={pay} aria-label={airwallex ? 'Airwallex 支付' : '模拟支付'}>
            <SubmitOrder label={`${airwallex ? '前往 Airwallex 支付' : '确认模拟支付'} ${money(order.amount)}`} />
          </form>
        )}
        {available && (
          <form action={cancel} aria-label="取消订单">
            <CancelOrderButton title={order.title} />
          </form>
        )}
        <Link href={`/kb-profile/${order.baseId}`}>返回知识库</Link>
      </div>
    </OrderFrame>
  )
}
