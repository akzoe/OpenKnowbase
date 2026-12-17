import { listReviews, listAudit } from '@/packages/operations/lists'
import { statusTone } from '@/packages/admin-ui/status'
import { reviewAction } from '../actions'
import { adminList, Operation, type PageProps, price, RecordRow, relationId, time, Workspace } from '../workspace'

export const metadata = { title: '内容审核' }

const status = { pending: '待审核', approved: '已通过', rejected: '已驳回' }
const events: Record<string, string> = {
  'admin.knowledge-base.create': '新建知识库', 'admin.knowledge-base.update': '修改知识库设置',
  'admin.knowledge-base.submit': '提交知识库审核', 'admin.knowledge-base.archive': '移入回收站',
  'admin.knowledge-base.restore': '恢复知识库', 'admin.knowledge-base.active': '开售知识库',
  'admin.knowledge-base.stopped': '停售知识库', 'admin.section.create': '新建栏目',
  'admin.section.update': '修改栏目', 'admin.section.delete': '删除栏目',
  'admin.note.create': '新建草稿', 'admin.note.update': '修改笔记', 'admin.note.publish': '发布或更新笔记',
  'admin.note.delete': '删除笔记',
  'creator.requested': '申请成为创作者', 'creator.approved': '通过创作者申请', 'creator.rejected': '驳回创作者申请',
  'product.submitted': '提交商品版本', 'product.approved': '通过商品版本', 'product.rejected': '驳回商品版本',
  'user.disabled': '停用账户', 'user.enabled': '恢复账户',
  'sale.blocked': '强制停售', 'sale.unblocked': '解除强制停售', 'sale.stopped': '停售', 'sale.active': '开售',
  'base.restricted': '限制知识库阅读', 'base.restored': '解除知识库阅读限制',
  'note.restricted': '限制笔记阅读', 'note.restored': '解除笔记阅读限制',
  'note.published': '发布笔记', 'note.withdrawn': '撤回笔记',
  'order.create': '创建订单', 'order.confirm': '确认支付', 'order.refund': '全额退款', 'order.cancel': '取消订单',
}

export default async function ReviewPage({ searchParams }: PageProps) {
  const { list } = await adminList('content-review', searchParams, {
    ...status, audit: '审计记录',
  })
  if (list.view === 'audit') {
    const audit = await listAudit(list)
    return (
      <Workspace list={list} results={audit} description="按时间倒序显示平台操作，处理原因仅供管理员核查。"
        searchLabel="操作对象编号或订单号">
        {audit.docs.map((event) => (
          <RecordRow key={event.id} title={events[event.action] || event.action} status={time(event.createdAt)}
            tone="time" meta={<>操作人 #{relationId(event.actor)} · {event.target}</>}>
            {event.action === 'order.create' ? (
              <p>已记录下单时的条款确认、商品版本、期限和价格。</p>
            ) : event.reason && <p>{event.reason}</p>}
          </RecordRow>
        ))}
      </Workspace>
    )
  }

  const results = await listReviews(list)
  return (
    <Workspace list={list} results={results} searchLabel="商品标题"
      description="核对待审版本的介绍、分类和价格。审核通过后版本立即生效，由创作者另行开售。">
      {results.docs.map((version) => (
        <RecordRow key={version.id} title={version.title} tone={statusTone(version.status)} status={status[version.status]}
          meta={<>知识库 #{relationId(version.base)} · 商品版本 #{version.id} · {version.category} · {time(version.createdAt)}</>}>
          <p>{version.description}</p>
          <div className="row">
            <strong>30 天 · {version.price30 ? price(version.price30) : '未提供'}</strong>
            <strong>365 天 · {version.price365 ? price(version.price365) : '未提供'}</strong>
          </div>
          {version.reason && <p>审核意见：{version.reason}</p>}
          {version.status === 'pending' && (
            <Operation list={list} id={version.id} action={reviewAction} summary="审核版本"
              explanation="驳回时请说明需要修改的内容，创作者将看到审核意见。"
              commands={{ approved: '通过审核', rejected: '驳回申请' }} label="审核意见（驳回必填）" optional />
          )}
        </RecordRow>
      ))}
    </Workspace>
  )
}
