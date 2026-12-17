import Link from 'next/link'
import type { ReactNode } from 'react'
import { requireRole } from '@/lib/auth'
import { cms } from '@/lib/cms'
import { cn } from '@/lib/cn'
import { governanceAction } from './actions'
import { type OperationAction, OperationForm, WorkspaceNote, WorkspaceSubmit } from './workspace-submit'
import styles from './workspace.module.css'

const sections = {
  orders: '订单管理',
  'content-review': '内容审核',
  users: '用户管理',
  support: '售后与举报',
  reconciliation: '渠道对账',
  finance: '创作者结算',
  kbs: '知识库管理',
}

type Section = keyof typeof sections

const sectionIcons: Record<Section, string> = {
  orders: 'M4 2h12v16l-3-2-3 2-3-2-3 2z M7 6h6M7 10h4',
  'content-review': 'M15 3H4v14h12v-6 M8 8l3 3 7-8',
  users: 'M13 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M3 17a6.5 5 0 0 1 13 0',
  support: 'M4 14H2v-4a8 8 0 0 1 16 0v4h-3V9h3 M2 9h3v5H4 M16 14q0 4-6 4',
  reconciliation: 'M2 6h15l-4-4 M18 14H3l4 4',
  finance: 'M3 3v14h15 M7 13V9m4 4V4m4 9V7',
  kbs: 'M2 4q4-2 8 1 4-3 8-1v12q-4-2-8 1-4-3-8-1z M10 5v12',
}

export type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function adminList(
  section: Section,
  searchParams: PageProps['searchParams'],
  filters: Record<string, string>,
) {
  const path = `/admin/${section}`
  const admin = await requireRole('admin', path)
  const params = await searchParams
  const view = typeof params.view === 'string' && Object.hasOwn(filters, params.view)
    ? params.view : Object.keys(filters)[0]
  const page = typeof params.page === 'string' && /^[1-9]\d{0,5}$/.test(params.page)
    ? Number(params.page) : 1
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : ''
  const options = { depth: 0, page, limit: 12, sort: '-id' }
  const { result } = params
  return {
    payload: await cms(), options, adminId: admin.id,
    list: { section, path, filters, view, page, q, result },
  }
}

type List = Awaited<ReturnType<typeof adminList>>['list']
type Results = { totalDocs: number; totalPages: number; docs: unknown[] }

type PillTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

/** Derive a semantic pill tone from the exact Chinese status strings the pages pass in. */
const statusTones: Record<string, PillTone> = {
  // success: active, paid, approved
  已支付: 'success', 已通过: 'success', 在售: 'success',
  创作者: 'success', 管理员: 'success',
  // warning: pending states
  待支付: 'warning', 待审核: 'warning', 申请成为创作者: 'warning',
  已限制阅读: 'warning', 限制阅读: 'warning',
  // danger: destructive or negative terminal states
  已退款: 'danger', 已驳回: 'danger', 已停用: 'danger', 强制停售中: 'danger',
  // neutral: inactive or archived states
  已取消: 'neutral', 已停售: 'neutral', 已撤回: 'neutral', 草稿: 'neutral', 读者: 'neutral',
  // info
  已发布: 'info',
}

function pillTone(status: string): PillTone {
  return statusTones[status] ?? 'neutral'
}

export function AdminNav({ section }: { section: Section }) {
  return (
    <nav aria-label="管理后台" className={styles.navigation}>
      <span className="eyebrow">管理后台</span>
      {Object.entries(sections).map(([name, title]) => (
        <Link key={name} href={`/admin/${name}`} aria-current={name === section ? 'page' : undefined}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d={sectionIcons[name as Section]} />
          </svg>
          {title}
        </Link>
      ))}
    </nav>
  )
}

export function Workspace({ list, results, searchLabel, description, overview, children }: {
  list: List
  results: Results
  searchLabel: string
  description: string
  overview?: ReactNode
  children: ReactNode
}) {
  const { section, path, filters, view, page, q, result } = list
  const href = (tab: string, index = 1) => {
    const query = new URLSearchParams({ view: tab })
    if (index > 1) query.set('page', String(index))
    if (q && tab === view) query.set('q', q)
    return `${path}?${query}`
  }
  const firstView = Object.keys(filters)[0]
  const outOfRange = page > 1 && !results.docs.length
  return (
    <main className={cn('wrap page', styles.workspace)}>
      <AdminNav section={section} />
      <section className={cn('stack', styles.content)}>
        <header>
          <h1>{sections[section]}</h1>
          <p className="muted">{description}</p>
        </header>
        {overview}
        <div className={styles.tools}>
          <nav className={styles.filters} aria-label="筛选记录">
            {Object.entries(filters).map(([name, label]) => (
              <Link key={name} href={href(name)} aria-current={name === view ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <search>
            <form className={styles.search} action={path} method="get" aria-label={searchLabel} key={`${view}-${q}`}>
              <input type="hidden" name="view" value={view} />
              <label className="field" htmlFor="admin-query">
                {searchLabel}
                <input id="admin-query" name="q" type="search" maxLength={100} defaultValue={q}
                  autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              </label>
              <button type="submit" className="btn">搜索</button>
              {q && results.docs.length > 0 && <Link className="btn secondary" href={`${path}?view=${view}`}>清空</Link>}
            </form>
          </search>
        </div>
        {result === 'saved' && (
          <p role="status" className="notice">
            {section === 'orders' ? '操作成功。请核对订单状态和退款进度。' : '操作成功，已写入审计记录。'}
          </p>
        )}
        <div className={styles.summary}>
          <h2>{filters[view]}</h2>
          <span className={cn('muted', styles.count)}>共 {results.totalDocs} 条</span>
        </div>
        {results.docs.length ? <div className={styles.records}>{children}</div> : (
          <div className={styles.empty}>
            {outOfRange ? <p>本页已没有记录。<Link href={href(view)}>返回第一页</Link></p>
              : q ? <p>没有匹配的记录。<Link href={`${path}?view=${view}`}>清空搜索</Link></p>
              : view !== firstView ? <p>暂无记录。<Link href={href(firstView)}>查看{filters[firstView]}</Link></p>
              : section === 'orders' ? <p>暂无订单。<Link href="/admin/kbs">查看知识库</Link></p>
              : section === 'support' ? <p>暂无工单。<Link href="/admin/orders">查看订单</Link></p>
              : section === 'kbs' ? <p>暂无知识库。<Link href="/admin/users?view=creator">查看创作者</Link></p>
              : <p>暂无记录。<Link href="/admin/content-review?view=audit">查看审计记录</Link></p>}
          </div>
        )}
        {!outOfRange && results.totalPages > 1 && (
          <nav aria-label="列表分页" className={cn('row', styles.pagination)}>
            {page > 1 && <Link className="btn secondary" href={href(view, Math.min(page - 1, results.totalPages || 1))}>上一页</Link>}
            <span>第 {page} 页，共 {results.totalPages || 1} 页</span>
            {page < results.totalPages && <Link className="btn secondary" href={href(view, page + 1)}>下一页</Link>}
          </nav>
        )}
      </section>
    </main>
  )
}

export function RecordRow({ title, status, tone, meta, children }: {
  title: string; status?: string; tone?: PillTone | 'time'; meta: ReactNode; children?: ReactNode
}) {
  const badge = tone === 'time'
    ? <time className={styles.timestamp}>{status}</time>
    : <strong className={cn(styles.pill, styles[tone ?? pillTone(status ?? '')])}>{status}</strong>
  return (
    <article className={styles.record}>
      <header>
        <h3>{title}</h3>
        {status && badge}
      </header>
      <div className={styles.meta}>{meta}</div>
      {children}
    </article>
  )
}

const confirmations: Record<string, { action: string; effect?: string; danger?: boolean }> = {
  refund: { action: '退款', danger: true },
  reconcile: { action: '对账与补偿' },
  approve: { action: '同意退款', danger: true },
  reject: { action: '拒绝退款', effect: '读者会看到审核意见，之后可以重新申请。' },
  'user.disabled': { action: '停用账户', danger: true },
  'sale.blocked': { action: '强制停售', danger: true, effect: '将停止接收新订单。已购买的读者仍可阅读，解除后需创作者重新开售。' },
  'base.restricted': { action: '限制知识库阅读', danger: true, effect: '所有读者都将暂时无法阅读这个知识库，原阅读期限保持不变。' },
  'note.restricted': { action: '限制笔记阅读', danger: true, effect: '所有读者都将暂时无法阅读这篇笔记，原阅读期限保持不变。' },
  'creator.approved': { action: '通过申请', effect: '该用户将获得创作者权限，可以创建知识库并提交商品审核。' },
  'creator.rejected': { action: '驳回申请', danger: true, effect: '本次申请将被退回。邀请仍然有效，读者可重新申请。' },
  approved: { action: '通过审核', effect: '该版本将立即生效并停售。创作者需重新开售。' },
  rejected: { action: '驳回申请', danger: true, effect: '该版本将退回创作者修改。创作者会看到审核意见。' },
  REVIEWED: { action: '受理工单', effect: '回复将发给提交人，工单将标记为已受理。' },
  RESOLVED: { action: '办结工单', effect: '回复将发给提交人。办结后无法再修改工单。' },
  DISMISSED: { action: '驳回工单', danger: true, effect: '回复将发给提交人。驳回后无法再修改工单。' },
}

export function Operation({ list, id, requestId, summary, explanation, action = governanceAction, commands,
  label = '处理原因（必填）', optional = false }: {
  list: List
  id: number | string
  requestId?: number | null
  summary: string
  explanation: string
  action?: OperationAction
  commands: Record<string, string>
  label?: string | null
  optional?: boolean
}) {
  const key = `action-${Object.keys(commands)[0]}-${id}`
  const allDestructive = Object.keys(commands).every((command) => confirmations[command]?.danger)
  return (
    <details className={styles.operation}>
      <summary id={key} className={cn(allDestructive && styles.dangerSummary)}>
        {summary}<span className="disclosure-icon" aria-hidden="true" />
      </summary>
      <OperationForm action={action} aria-labelledby={key}
        invalid={list.section === 'support' ? '请核对工单，填写 1 至 500 字的回复。' : undefined}
        failed={list.section === 'orders' ? '未能确认结果。请先查看交易明细，核对原单和退款状态。' : undefined}>
        <input type="hidden" name="id" value={id} />
        {requestId && <input type="hidden" name="requestId" value={requestId} />}
        <input type="hidden" name="page" value={list.page} />
        <input type="hidden" name="q" value={list.q} />
        <input type="hidden" name="view" value={list.view} />
        <p id={`${key}-help`}>{explanation}</p>
        {label && (
          <label className="field" htmlFor={`${key}-reason`}>{label}
            <WorkspaceNote name="reason" rows={2} id={`${key}-reason`} maxLength={500}
              aria-describedby={`${key}-help`} required={!optional} />
          </label>
        )}
        <div className="row">
          {Object.entries(commands).map(([command, text], index) => {
            const confirmation = confirmations[command]
            return (
              <WorkspaceSubmit key={command} command={command}
                className={cn('btn', confirmation?.danger ? 'danger' : index > 0 && 'secondary')}
                confirmation={confirmation && {
                  danger: confirmation.danger,
                  title: `确认${confirmation.action}？`,
                  description: `编号 ${id}。${confirmation.effect ?? explanation}`,
                  confirmLabel: `确定${confirmation.action}`,
                }}>
                {text}
              </WorkspaceSubmit>
            )
          })}
        </div>
      </OperationForm>
    </details>
  )
}

export function relationId(value: number | { id: number }) {
  return typeof value === 'number' ? value : value.id
}

export function time(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
  })
}

export function price(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`
}
