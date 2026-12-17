import { revalidatePath } from 'next/cache'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { noteReasons, orderReasons, parseSupportTarget, readerSupport, submitSupport, supportStatuses } from '@/lib/support'
import { SubmitOrder } from '../payment/SubmitOrder'
import { TicketDetails, ticketTitle } from './details'
import styles from './support.module.css'

export const metadata = { title: '售后与举报', robots: { index: false } }

async function submit(form: FormData) {
  'use server'
  await requireUser('/support')
  const target = parseSupportTarget({ order: form.get('order'), note: form.get('note') })
  const result = await submitSupport(form).catch(() => 'failed')
  const query = new URLSearchParams({ result })
  if (result === 'invalid' && target) {
    for (const [key, value] of Object.entries(target)) query.set(key, value)
  }
  revalidatePath('/support')
  revalidatePath('/admin/support')
  redirect(`/support?${query}`)
}

export default async function SupportPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = await searchParams
  const page = typeof query.page === 'string' && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1
  const { item, history } = await readerSupport(parseSupportTarget(query), page)
  const unavailable = query.result === 'unavailable' || (!item && (query.order != null || query.note != null))
  const invalid = query.result === 'invalid'
  const showOrderLink = !item && !history.docs.length && page === 1
  return (
    <main className={cn('wrap page stack', styles.shell)}>
      <header>
        <h1>售后与举报</h1>
        {!showOrderLink && <Link className="btn secondary" href="/account/orders">我的订单</Link>}
      </header>
      <p>从「我的订单」发起售后或申诉，或在笔记页举报内容。运营人员会人工核对，处理进度和回复显示在这里。提交申请不会自动退款。</p>
      {unavailable && <p role="alert" className="error">无法提交，请从自己的订单或可查看的笔记重新进入。</p>}
      {query.result === 'submitted' && <p role="status" className="notice">已提交，请在下方查看进度。</p>}
      {query.result === 'unchanged' && <p role="alert" className="error">同类问题可能正在处理，或内容已更改。请先核对下方记录。</p>}
      {query.result === 'failed' && <p role="alert" className="error">未能确认提交结果。请先核对下方记录，再决定是否重试。</p>}
      {item && (
        <form className="panel stack" action={submit} aria-labelledby="target">
          <h2 id="target">{item.kind === 'order' ? '售后与申诉' : '举报笔记'} · {item.title}</h2>
          {item.kind === 'order' ? (
            <>
              <input type="hidden" name="order" value={item.reference} />
              <p className="muted">订单号 <code>{item.reference}</code></p>
              <fieldset>
                <legend>申请类型（必选）</legend>
                {Object.entries(orderReasons).map(([value, label]) => (
                  <label className={styles.choice} htmlFor={value} key={value}>
                    <input id={value} type="radio" name="reason" value={value} required defaultChecked={value === 'SERVICE'} />
                    {label}
                  </label>
                ))}
              </fieldset>
            </>
          ) : (
            <>
              <input type="hidden" name="note" value={item.id} />
              <label className="field" htmlFor="reason">举报原因（必选）
                <select id="reason" name="reason" defaultValue="" required>
                  <option value="" disabled>请选择举报原因</option>
                  {Object.entries(noteReasons).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </label>
            </>
          )}
          <div className="field">
            <label htmlFor="description">问题说明（必填）</label>
            <p className="muted" id="help">限 500 字。请说明遇到的问题和希望如何处理。请勿填写密码、验证码、银行卡号或他人隐私。</p>
            <textarea id="description" name="description" rows={4} maxLength={500} required
              aria-invalid={invalid || undefined} aria-describedby={invalid ? 'help invalid' : 'help'} />
            {invalid && <p role="alert" className="error" id="invalid">请选择类型或原因，并填写 1 至 500 字的问题说明。</p>}
          </div>
          <div className="row">
            <SubmitOrder primary label={item.kind === 'order' ? '提交申请' : '提交举报'} />
            <Link className="btn secondary" href="/support">取消</Link>
          </div>
        </form>
      )}
      <header>
        <h2>我的记录</h2>
        <span className="muted">共 {history.totalDocs} 条 · 北京时间</span>
      </header>
      {!history.docs.length && (
        <div className={cn('panel', styles.empty)}>
          <p className="muted">此页暂无记录。</p>
          {page > 1 ? (
            <Link className="btn secondary" href="/support">返回第一页</Link>
          ) : showOrderLink && (
            <Link className="btn secondary" href="/account/orders">我的订单</Link>
          )}
        </div>
      )}
      {history.docs.map((ticket) => (
        <article className="panel stack" key={ticket.id}>
          <header>
            <h3>{ticketTitle(ticket)}</h3>
            <strong className={styles.status}>{supportStatuses[ticket.status]}</strong>
          </header>
          <TicketDetails ticket={ticket} />
        </article>
      ))}
      {(history.totalPages > 1 || page > 1) && (
        <nav className="row" aria-label="记录翻页">
          {page > 1 && <Link className="btn secondary" href={`/support?page=${Math.min(history.totalPages, page - 1)}`}>上一页</Link>}
          <span>第 {page} 页，共 {history.totalPages} 页</span>
          {page < history.totalPages && <Link className="btn secondary" href={`/support?page=${page + 1}`}>下一页</Link>}
        </nav>
      )}
    </main>
  )
}
