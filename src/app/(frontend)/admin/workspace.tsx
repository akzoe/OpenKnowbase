import Link from 'next/link'
import type { ReactNode } from 'react'
import { requireRole } from '@/lib/auth'
import { cms } from '@/lib/cms'
import { governanceAction } from './actions'
import { WorkspaceSubmit } from './workspace-submit'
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
  return (
    <main className={`wrap page ${styles.workspace}`}>
      <AdminNav section={section} />
      <section className={`stack ${styles.content}`}>
        <header>
          <h1>{sections[section]}</h1>
          <p className="muted">{description}</p>
        </header>
        {result === 'saved' && (
          <p role="status" className="notice">
            {section === 'orders' ? '操作成功。请核对订单状态和退款进度。' : '操作成功，已写入审计记录。'}
          </p>
        )}
        {result === 'invalid' && <p role="alert" className="error">请检查操作对象并按要求填写原因，限 500 字以内。</p>}
        {result === 'failed' && <p role="alert" className="error">未能完成操作。请核对最新状态后再试。</p>}
        {overview}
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
                autoComplete="off" autoCorrect="off" spellCheck={false} />
            </label>
            <button type="submit" className="btn secondary">搜索</button>
            {q && <Link className="btn secondary" href={`${path}?view=${view}`}>清空</Link>}
          </form>
        </search>
        <div className={styles.summary}>
          <h2>{filters[view]}</h2>
          <span className={`muted ${styles.count}`}>共 {results.totalDocs} 条</span>
        </div>
        {results.docs.length ? <div className={styles.records}>{children}</div> : (
          <div className="panel muted">{q ? '没有匹配的记录，请更换关键词。' : '当前没有记录。'}</div>
        )}
        {(results.totalPages > 1 || page > 1) && (
          <nav aria-label="列表分页" className={`row ${styles.pagination}`}>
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
    : <strong className={`${styles.pill} ${styles[tone ?? pillTone(status ?? '')]}`}>{status}</strong>
  return (
    <article className={styles.record}>
      <header>
        <h3>{title}</h3>
        {status && badge}
      </header>
      <div className="muted">{meta}</div>
      {children}
    </article>
  )
}

/** Command keys whose effects are destructive or restrictive; these render as danger buttons. */
const destructiveCommands = /^(refund|user\.disabled|sale\.blocked|base\.restricted|note\.restricted|creator\.rejected|rejected|approve)$/

export function Operation({ list, id, requestId, summary, explanation, action = governanceAction, commands,
  label = '处理原因（必填）', optional = false }: {
  list: List
  id: number | string
  requestId?: number | null
  summary: string
  explanation: string
  action?: (data: FormData) => Promise<void>
  commands: Record<string, string>
  label?: string | null
  optional?: boolean
}) {
  const key = `action-${Object.keys(commands)[0]}-${id}`
  const allDestructive = Object.keys(commands).every((command) => destructiveCommands.test(command))
  return (
    <details className={styles.operation}>
      <summary id={key} className={allDestructive ? styles.dangerSummary : undefined}>
        {summary}<span className="disclosure-icon" aria-hidden="true" />
      </summary>
      <form action={action} className="stack" aria-labelledby={key}>
        <input type="hidden" name="id" value={id} />
        {requestId && <input type="hidden" name="requestId" value={requestId} />}
        <input type="hidden" name="page" value={list.page} />
        <input type="hidden" name="q" value={list.q} />
        <input type="hidden" name="view" value={list.view} />
        <p id={`${key}-help`}>{explanation}</p>
        {label && (
          <label className="field" htmlFor={`${key}-reason`}>{label}
            <textarea name="reason" rows={2} id={`${key}-reason`} maxLength={500}
              aria-describedby={`${key}-help`} required={!optional} />
          </label>
        )}
        <div className="row">
          {Object.entries(commands).map(([command, text], index) => (
            <WorkspaceSubmit
              className={destructiveCommands.test(command) ? styles.dangerBtn : index ? 'btn secondary' : 'btn'}
              key={command} command={command}>
              {text}
            </WorkspaceSubmit>
          ))}
        </div>
      </form>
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
