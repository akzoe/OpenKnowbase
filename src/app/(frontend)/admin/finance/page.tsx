import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { sandboxEnabled } from '@/lib/commerce'
import { adminStatement, fen, percent, recordSettlement, setTerms } from '@/lib/earnings'
import { cursor, Statement } from '../../Statement'
import { AdminNav, type PageProps, time } from '../workspace'
import styles from '../workspace.module.css'

export const metadata = { title: '创作者结算' }

export default async function Finance({ searchParams }: PageProps) {
  await requireRole('admin', '/admin/finance')
  const query = await searchParams
  const creator = typeof query.creator === 'string' && /^[1-9]\d{0,14}$/.test(query.creator) ? Number(query.creator) : 0
  const sandbox = sandboxEnabled()
  const sheet = creator ? await adminStatement(creator, sandbox, cursor(query.before)) : null
  const href = `/admin/finance?creator=${creator}`
  const version = sheet?.terms?.id ?? 0
  const amount = sheet ? sheet.totals.earned - sheet.totals.paid : 0
  const through = sheet?.totals.throughEntry ?? 0
  const canRecord = !sandbox && process.env.OKB_ENV === 'production' && process.env.OKB_LOCAL !== '1' &&
    sheet && !sheet.user.disabled && !sheet.missing && !sheet.totals.unsettled && amount > 0

  async function save(form: FormData) {
    'use server'
    await requireRole('admin')
    const field = (key: string) => String(form.get(key) ?? '').trim()
    let saved = false
    try {
      if (field('action') === 'terms') saved = await setTerms(creator, version, field('rate'), field('reason'))
      if (field('action') === 'settle' && canRecord && field('confirmed') === 'yes') {
        saved = await recordSettlement(creator, through, amount, field('receipt'))
      }
    } catch {
      console.error('finance.save_failed')
    }
    revalidatePath('/admin/finance')
    revalidatePath('/creator-earnings')
    revalidatePath('/creator-onboarding')
    redirect(`${href}&result=${saved ? 'saved' : 'failed'}`)
  }

  return <main className={`wrap page ${styles.workspace}`}>
    <AdminNav section="finance" />
    <div className={`stack ${styles.content}`}>
      <h1>创作者结算</h1>
      <form className="row" action="/admin/finance" method="get" aria-label="查看账户">
        <label className="field">账户编号
          <input name="creator" required inputMode="numeric" pattern="[1-9][0-9]{0,14}" defaultValue={creator || ''} />
        </label>
        <button className="btn" type="submit">查看账户</button>
        <Link href="/admin/users">从用户管理选择</Link>
      </form>
      {query.result === 'saved' && <p role="status" className="notice">已登记，操作记录已保存。</p>}
      {query.result === 'failed' && <p role="alert" className="error">未确认登记结果。请先刷新，核对最新约定、余额和凭证编号，避免重复付款。</p>}
      {creator > 0 && !sheet && <p role="alert">未找到可查看的读者或创作者。</p>}
      {sheet && <>
        <section className="panel stack">
          <h2>{sheet.user.name || '账户'} #{creator}</h2>
          {sheet.terms ? <p>约定 #{sheet.terms.id} · 创作者分成 {percent(sheet.terms.bps)} · {time(sheet.terms.at)}</p>
            : <p>尚未登记约定。读者收到邀请并通过审核后才能创作。</p>}
          {sheet.basis && <p>登记依据 · {sheet.basis}</p>}
          {Boolean(sheet.user.requested && !sheet.terms) &&
            <p>这份申请早于邀请制。请先在用户管理退回申请，登记邀请后由读者重新确认。</p>}
          {!sheet.user.disabled && !sheet.user.requested ? (
            <form className="stack" action={save} aria-label="登记创作者约定">
              <label className="field">创作者分成百分比（0 至 100，最多两位小数）
                <input name="rate" inputMode="decimal" pattern="[0-9]{1,3}([.][0-9]{1,2})?" required />
              </label>
              <label className="field">双方确认的协议编号或变更依据
                <input name="reason" maxLength={300} required />
              </label>
              <p>请先与对方确认。登记后仅影响新订单，平台承担渠道手续费。</p>
              <button className="btn primary" name="action" value="terms" type="submit">
                {sheet.user.role === 'reader' && !sheet.terms ? '登记并邀请' : '登记新约定'}
              </button>
            </form>
          ) : <p>账户停用或申请待审核时，暂不能更改约定。</p>}
        </section>
        {sheet.user.role === 'creator' && <>
          {Boolean(sheet.missing) && <p role="alert">有 {sheet.missing} 笔历史订单缺少分成约定，暂缓结算，请人工核账。</p>}
          <Statement statement={sheet} sandbox={sandbox} href={href} />
          {sheet.receipts.length > 0 && <details className="panel">
            <summary>查看最近结算的付款凭证编号</summary>
            {sheet.receipts.map(row => <p key={row.id}>结算 #{row.id} · {row.receipt}</p>)}
          </details>}
          {canRecord && <form className="panel stack" action={save} aria-label="登记线下结算">
            <h2>登记已完成的线下付款</h2>
            <p>截至流水 #{through}，本次全额结算 {fen(amount)}。登记只记账，不执行转账。</p>
            <label className="field">付款凭证编号（6 至 80 位字母、数字、下划线或短横线）
              <input name="receipt" required pattern="[A-Za-z0-9_\-]{6,80}" />
            </label>
            <label><input type="checkbox" name="confirmed" value="yes" required /> 我已核对渠道账单和付款凭证，确认款项已付。</label>
            <button className="btn primary" type="submit" name="action" value="settle">登记结算</button>
          </form>}
        </>}
      </>}
    </div>
  </main>
}
