import type { Where } from 'payload'
import { sandboxEnabled } from '@/lib/commerce'
import { refundAction } from '../actions'
import { adminList, Operation, type PageProps, price, RecordRow, relationId, time, Workspace } from '../workspace'

export const metadata = { title: '订单管理' }

const statuses = { pending: '待支付', paid: '已支付', cancelled: '已取消', refunded: '已退款' }

export default async function OrdersPage({ searchParams }: PageProps) {
  const { payload, list, options } = await adminList('orders', searchParams, {
    all: '全部订单', ...statuses,
  })
  const where: Where = {}
  if (list.view !== 'all') where.status = { equals: list.view }
  if (list.q) where.or = [{ reference: { contains: list.q } }, { title: { contains: list.q } }]
  const results = await payload.find({ collection: 'orders', ...options, where })

  return (
    <Workspace list={list} results={results} searchLabel="订单号或知识库名称"
      description="核对购买时的价格和期限。退款将撤销该订单对应的阅读权限。">
      {results.docs.map((order) => (
        <RecordRow key={order.id} title={order.title} status={statuses[order.status]}
          meta={<>订单号 {order.reference} · 读者 #{relationId(order.buyer)} · {time(order.createdAt)}</>}>
          <p>{price(order.amount)} · {order.termDays} 天 · {order.provider === 'sandbox' ? '模拟支付' : order.provider}</p>
          {sandboxEnabled() && order.status === 'paid' && order.paidAt && order.provider === 'sandbox' && (
            <Operation list={list} action={refundAction} id={order.reference} summary="全额退款"
              label="退款原因（必填）" commands={{ refund: '确认退款' }}
              explanation={`将模拟退回 ${price(order.amount)}，并撤销这笔订单的阅读权限。此操作无法撤回。`} />
          )}
        </RecordRow>
      ))}
    </Workspace>
  )
}
