import Link from 'next/link'
import type { Where } from 'payload'
import { adminList, Operation, type PageProps, RecordRow, time, Workspace } from '../workspace'

export const metadata = { title: '用户管理' }

const roles = { reader: '读者', creator: '创作者', admin: '管理员' }

export default async function UsersPage({ searchParams }: PageProps) {
  const { payload, list, options } = await adminList('users', searchParams, {
    all: '全部用户', requested: '创作者申请', creator: '创作者', disabled: '已停用',
  })
  const where: Where = {}
  if (list.view === 'requested') where.creatorRequested = { equals: true }
  if (list.view === 'disabled') where.disabled = { equals: true }
  if (list.view === 'creator') where.role = { equals: 'creator' }
  if (list.q) where.or = [
    { displayName: { contains: list.q } }, { username: { contains: list.q } },
    ...(/^[1-9]\d{0,14}$/.test(list.q) ? [{ id: { equals: Number(list.q) } }] : []),
  ]
  const results = await payload.find({
    collection: 'users', ...options, where, sort: ['-creatorRequested', '-id'],
    select: { displayName: true, username: true, phone: true, email: true, role: true, creatorRequested: true, disabled: true, bio: true, createdAt: true },
  })

  return (
    <Workspace list={list} results={results} searchLabel="昵称、用户名或账户编号"
      description="优先显示创作者申请。停用账户会立即结束所有登录会话。">
      {results.docs.map((user) => (
        <RecordRow key={user.id} title={user.displayName || user.username || `用户 #${user.id}`}
          status={user.disabled ? '已停用' : user.creatorRequested ? '申请成为创作者' : roles[user.role]}
          meta={<>#{user.id} {user.username && `· @${user.username}`} · {roles[user.role]} · {time(user.createdAt)} 注册</>}>
          {user.bio && <p>{user.bio}</p>}
          {user.role !== 'admin' && <Link href={`/admin/finance?creator=${user.id}`} prefetch={false}>
            {user.role === 'reader' ? '创作者邀请' : '分成与结算'}
          </Link>}
          {user.creatorRequested && user.role === 'reader' && !user.disabled && (
            <Operation list={list} id={user.id} summary="处理申请"
              explanation="通过后，该用户可创建知识库并提交商品审核。驳回后可重新申请。"
              commands={{ 'creator.approved': '通过申请', 'creator.rejected': '驳回申请' }} />
          )}
          {user.role !== 'admin' && (!user.disabled || user.phone || !user.email.endsWith('.invalid')) && (
            <Operation list={list} id={user.id} summary={user.disabled ? '恢复账户' : '停用账户'}
              explanation={user.disabled ? '恢复后，用户需重新登录。' : '该用户将退出所有设备，且暂时无法登录。'}
              commands={user.disabled ? { 'user.enabled': '确认恢复' } : { 'user.disabled': '确认停用' }} />
          )}
        </RecordRow>
      ))}
    </Workspace>
  )
}
