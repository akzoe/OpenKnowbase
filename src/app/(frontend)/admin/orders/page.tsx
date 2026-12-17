import Link from 'next/link'
import type { Where } from 'payload'
import { cn } from '@/lib/cn'
import { sandboxEnabled } from '@/lib/commerce'
import { adminQueue, adminTransactions } from '@/lib/transactions'
import { adminRefundStatuses as refundStatuses } from '../../account/orders/refund-status'
import { reconcileAction, refundAction } from '../actions'
import { adminList, Operation, type PageProps, price, RecordRow, relationId, time, Workspace } from '../workspace'
import styles from '../workspace.module.css'

export const metadata = { title: '订单管理' }

const statuses = { pending: '待支付', paid: '已支付', cancelled: '已取消', refunded: '已退款' }
const eventNames: Record<string, string> = {
  'order.create': '创建订单', 'order.confirm': '确认支付', 'order.cancel': '取消订单', 'order.refund': '退款成功',
  'refund.requested': '申请退款', 'refund.rejected': '拒绝退款', 'refund.processing': '退款处理中', 'refund.failed': '退款失败',
  'checkout.created': '创建支付会话', 'reconcile.start': '发起对账', 'reconcile.checked': '完成对账',
  'reconcile.error': '对账异常', 'payment.error': '支付异常', 'refund.error': '退款异常', 'webhook.error': '渠道通知异常',
}

function Queue({ items, query }: { items: Awaited<ReturnType<typeof adminQueue>>; query: string }) {
  return (
    <details className={styles.queue} open={!query && items.length > 0} key={query}>
      <summary>待审核与异常（{items.length}）</summary>
      {items.length ? (
        <ul>
          {items.map(({ reference, issue, at }) => (
            <li key={`${reference}-${issue}`}>
              <Link href={`/admin/orders?q=${encodeURIComponent(reference)}`} prefetch={false}>
                <strong>{issue}</strong>
                <code>{reference}</code>
                <time dateTime={at}>{time(at)}</time>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="muted">暂无待审核或异常订单。<Link href="/admin/reconciliation">查看渠道对账</Link></p>}
    </details>
  )
}

export default async function OrdersPage({ searchParams }: PageProps) {
  const { payload, list, options, adminId } = await adminList('orders', searchParams, {
    all: '全部订单', ...statuses,
  })
  const where: Where = {}
  if (list.view !== 'all') where.status = { equals: list.view }
  if (list.q) where.or = [{ reference: { contains: list.q } }, { title: { contains: list.q } }]
  const [results, queue] = await Promise.all([
    payload.find({ collection: 'orders', ...options, where }), adminQueue(),
  ])
  const transactions = await adminTransactions(results.docs.map((order) => order.reference))
  const issues = new Map(queue.map(({ reference, issue }) => [reference, issue]))

  return (
    <Workspace list={list} results={results} searchLabel="订单号或知识库名称"
      overview={<Queue items={queue} query={list.q} />}
      description="时间均为北京时间。审核和退款处理期间保留原有阅读权限，退款成功后只收回该笔订单的权限。">
      {results.docs.map((order) => {
        const transaction = transactions.get(order.reference)
        const refund = transaction?.refundStatus
        const airwallex = order.provider === 'airwallex'
        const sandbox = order.provider === 'sandbox' && sandboxEnabled()
        const paid = order.status === 'paid' && order.paidAt
        const issue = issues.get(order.reference)
        const ownOrder = relationId(order.buyer) === adminId
        const checkRefund = refund === 'processing' || refund === 'failed'
        return (
          <RecordRow key={order.id} title={order.title} status={statuses[order.status]}
            meta={<>订单号 {order.reference} · 读者 #{relationId(order.buyer)} · {time(order.createdAt)}</>}>
            <p><strong>{price(order.amount)}</strong> · {order.termDays} 天 · {airwallex ? 'Airwallex' : order.provider === 'sandbox' ? '模拟支付' : 'Stripe（历史订单）'}</p>
            {issue && !refund && <p className="error">{issue}</p>}
            {refund && (
              <div className={cn(refund === 'failed' ? 'error' : 'notice')}>
                <strong>{refundStatuses[refund]}</strong>
                {issue && issue !== refundStatuses[refund] && issue !== '待审核退款' && <p>{issue}</p>}
                {transaction.reason && <p>申请原因　{transaction.reason}</p>}
                {transaction.reviewNote && <p>审核意见　{transaction.reviewNote}</p>}
              </div>
            )}
            <details>
              <summary>交易明细<span className="disclosure-icon" aria-hidden="true" /></summary>
              <dl className={styles.transaction}>
                <dt>商品版本</dt><dd>知识库 #{relationId(order.base)} · 版本 #{relationId(order.version)}</dd>
                <dt>支付时间</dt><dd>{order.paidAt ? time(order.paidAt) : '未支付'}</dd>
                {(airwallex || order.provider === 'stripe') && (
                  <>
                    <dt>结账会话</dt><dd><code>{transaction?.sessionId || '暂无'}</code></dd>
                    <dt>支付编号</dt><dd><code>{transaction?.paymentIntent || '暂无'}</code></dd>
                    <dt>退款编号</dt><dd><code>{transaction?.refundId || '暂无'}</code></dd>
                  </>
                )}
                <dt>阅读授权</dt>
                <dd>{transaction?.startsAt && transaction.endsAt
                  ? `${time(transaction.startsAt)} 至 ${time(transaction.endsAt)}` : '暂无授权记录'}</dd>
                {transaction?.revokedAt && <><dt>收回时间</dt><dd>{time(transaction.revokedAt)}</dd></>}
              </dl>
              {transaction?.events.length ? (
                <ol className={styles.events} aria-label="交易记录">
                  {transaction.events.map(({ action, at, actorId, detail }, index) => (
                    <li key={`${at}-${index}`}>
                      <time dateTime={at}>{time(at)}</time> · {eventNames[action] ?? action} · {actorId ? `用户 #${actorId}` : '系统'}
                      {detail && <p className="muted">{action === 'order.create'
                        ? '已记录下单时的条款确认、商品版本、期限和价格。' : detail}</p>}
                    </li>
                  ))}
                </ol>
              ) : <p className="muted">暂无交易记录。</p>}
            </details>
            {order.provider === 'stripe' && <p>旧渠道只读。请在原商户核对交易，按售后流程处理。</p>}
            {paid && refund === 'requested' && ownOrder && (
              <p className="muted">本人不能审核自己的退款申请，请由其他管理员处理。</p>
            )}
            {paid && refund === 'requested' && !ownOrder && (airwallex || sandbox) && (
              <Operation list={list} action={refundAction} id={order.reference} requestId={transaction?.requestId} summary="审核退款"
                label="审核意见（必填）" commands={{ approve: '同意退款', reject: '拒绝退款' }}
                explanation={`同意后将${airwallex ? '' : '模拟'}发起 ${price(order.amount)} 的全额退款，退款成功后收回本单阅读权限。读者能看到审核意见，拒绝后可重新申请。`} />
            )}
            {paid && sandbox && !refund && (
              <Operation list={list} action={refundAction} id={order.reference} summary="全额退款"
                label="退款原因（必填）" commands={{ refund: '确认退款' }}
                explanation={`将模拟退回 ${price(order.amount)}，并撤销这笔订单的阅读权限。此操作无法撤回。`} />
            )}
            {airwallex && !transaction?.sessionId && !checkRefund && issue && (
              <p className="muted">尚未记录 Airwallex 结账会话。请先按订单号向渠道核对。</p>
            )}
            {((airwallex && transaction?.sessionId) || ((airwallex || sandbox) && checkRefund)) && (
              <Operation list={list} action={reconcileAction} id={order.reference} summary="对账与补偿"
                label={null} commands={{ reconcile: '确认对账' }}
                explanation={checkRefund
                  ? '核对已批准的退款，必要时继续处理原退款。可安全重试，若渠道仍报错，请人工核对原单。'
                  : '核对 Airwallex 付款结果，补齐本单的支付记录和阅读授权。可安全重试。'} />
            )}
          </RecordRow>
        )
      })}
    </Workspace>
  )
}
