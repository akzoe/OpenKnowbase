import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireRole } from '@/packages/identity/session'
import { adminSupport, replyToSupport, supportStatuses } from '@/packages/operations/support'
import { TicketDetails, ticketTitle } from '../../support/details'
import { adminList, Operation, type PageProps, RecordRow, Workspace } from '../workspace'

export const metadata = { title: '售后与举报 · 管理后台', robots: { index: false } }

async function respond(kind: string, expected: string, form: FormData) {
  'use server'
  await requireRole('admin', '/admin/support')
  form.set('kind', kind)
  form.set('expected', expected)
  const result = await replyToSupport(form).catch(() => 'failed' as const)
  if (result !== 'saved') return result
  const query = new URLSearchParams({ result })
  for (const key of ['view', 'page', 'q']) {
    const value = form.get(key)
    if (typeof value === 'string' && value.length > 0 && value.length <= 100) query.set(key, value)
  }
  revalidatePath('/support')
  revalidatePath('/admin/support')
  redirect(`/admin/support?${query}`)
}

export default async function SupportQueue({ searchParams }: PageProps) {
  const { list, adminId } = await adminList('support', searchParams, { all: '全部记录', ...supportStatuses })
  const results = await adminSupport(list)
  return (
    <Workspace list={list} results={results} searchLabel="完整订单号、笔记编号或工单号"
      description="按北京时间显示。回复对提交人可见。办结或驳回后无法修改。退款、撤回或限制内容需另行核实和操作。">
      {results.docs.map((ticket) => {
        const open = ticket.status === 'PENDING' || ticket.status === 'REVIEWED'
        const commands: Record<string, string> = {}
        if (ticket.status === 'PENDING') commands.REVIEWED = '受理'
        commands.RESOLVED = '办结'
        commands.DISMISSED = '驳回'
        const order = ticket.kind === 'order'
        return (
          <RecordRow key={ticket.id} title={ticketTitle(ticket, true)} status={supportStatuses[ticket.status]}
            tone={open ? 'warning' : 'neutral'} meta={<>提交人 #{ticket.reporter}</>}>
            <TicketDetails admin ticket={ticket} />
            <p>
              <Link prefetch={false} href={order ? `/admin/orders?q=${encodeURIComponent(ticket.reference)}` : `/kb-note/${ticket.reference}`}>
                {order ? '核对订单' : '查看笔记'}
              </Link>
            </p>
            {open && (ticket.reporter === adminId ? <p>本人提交的工单，请交由其他管理员处理。</p> : (
              <Operation list={list} id={ticket.id} action={respond.bind(null, ticket.kind, ticket.status)}
                summary="处理并回复" label="给读者的回复（必填）" commands={commands}
                explanation="说明处理进度或核实结果，限 500 字。请勿写入内部意见、其他人的资料或未经确认的承诺。" />
            ))}
          </RecordRow>
        )
      })}
    </Workspace>
  )
}
