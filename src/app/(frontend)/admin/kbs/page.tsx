import Link from 'next/link'
import { listBases, listNotes } from '@/packages/operations/lists'
import { statusTone } from '@/packages/admin-ui/status'
import { adminList, Operation, type PageProps, RecordRow, relationId, Workspace } from '../workspace'

export const metadata = { title: '知识库管理' }

const noteStatus = { draft: '草稿', published: '已发布', withdrawn: '已撤回' }

export default async function KnowledgeBasesPage({ searchParams }: PageProps) {
  const { list } = await adminList('kbs', searchParams, {
    all: '全部知识库', blocked: '强制停售', restricted: '限制阅读', notes: '知识笔记', limited: '受限笔记', archived: '回收站',
  })
  if (list.view === 'notes' || list.view === 'limited') {
    const notes = await listNotes(list)
    return (
      <Workspace list={list} results={notes} searchLabel="笔记标题"
        description="限制仅对选中的笔记生效。读者的阅读期限保持不变。">
        {notes.docs.map((note) => (
          <RecordRow key={note.id} title={note.title} tone={statusTone(note.restricted ? 'restricted' : note.status)} status={note.restricted ? '已限制阅读' : noteStatus[note.status]}
            meta={<>笔记 #{note.id} · 知识库 #{relationId(note.base)} · {note.audience === 'public' ? '公开' : '订阅读者可读'}</>}>
            {note.status !== 'withdrawn' && <Link prefetch={false} href={`/admin/kbs/${relationId(note.base)}?note=${note.id}`}>编辑笔记</Link>}
            <p>{note.summary}</p>
            <details><summary>查看笔记正文<span className="disclosure-icon" aria-hidden="true" /></summary><p>{note.body}</p></details>
            <Operation list={list} id={note.id} summary={note.restricted ? '解除阅读限制' : '限制阅读'}
              explanation="所有读者均受此限制。处理原因仅用于内部审计。"
              commands={note.restricted ? { 'note.restored': '确认解除' } : { 'note.restricted': '确认限制' }} />
          </RecordRow>
        ))}
      </Workspace>
    )
  }

  const results = await listBases(list)
  return (
    <Workspace list={list} results={results} searchLabel="知识库名称"
      overview={<div className="row"><Link className="btn primary" href="/admin/kbs/new">新建知识库</Link></div>}
      description="强制停售会阻止新订单。限制阅读会暂停所有读者访问，包括已购买的读者。">
      {results.docs.map((base) => (
        <RecordRow key={base.id} title={base.title}
          tone={statusTone(base.archivedAt ? 'archived' : base.saleBlocked ? 'blocked' : base.saleStatus)} status={base.archivedAt ? '已删除' : base.saleBlocked ? '强制停售中' : base.saleStatus === 'active' ? '在售' : '已停售'}
          meta={<>知识库 #{base.id} · 创作者 #{relationId(base.creator)} · {base.category} · {base.restricted ? '已限制阅读' : '未限制阅读'}</>}>
          <Link href={`/admin/kbs/${base.id}`} prefetch={false}>
            {base.archivedAt ? '查看与恢复' : '管理设置、栏目与内容'}
          </Link>
          {!base.archivedAt && <>
          <Operation list={list} id={base.id} summary={base.saleBlocked ? '解除强制停售' : '强制停售'}
            explanation="不影响已有阅读权限。解除后仍需手动开售。"
            commands={base.saleBlocked ? { 'sale.unblocked': '确认解除停售' } : { 'sale.blocked': '确认停售' }} />
          <Operation list={list} id={base.id} summary={base.restricted ? '解除阅读限制' : '限制阅读'}
            explanation="适用于整个知识库。阅读期限保持不变，处理原因仅用于内部审计。"
            commands={base.restricted ? { 'base.restored': '确认解除限制' } : { 'base.restricted': '确认限制' }} />
          </>}
        </RecordRow>
      ))}
    </Workspace>
  )
}
