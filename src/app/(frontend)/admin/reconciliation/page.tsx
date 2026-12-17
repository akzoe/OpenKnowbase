import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cn } from '@/lib/cn'
import { reconciliationPath as path, reconciliationReport } from '@/packages/reconciliation/report'
import { lastClosedDay, reconciliationConfig } from '@/packages/reconciliation/report'
import { AdminNav, type PageProps, RecordRow, time } from '../workspace'
import { OperationForm, WorkspaceNote, WorkspaceSubmit } from '../workspace-submit'
import styles from '../workspace.module.css'
import { reviewAction, runAction } from './actions'

export const metadata = { title: '渠道对账' }

const providers = { stripe: 'Stripe', airwallex: '空中云汇' }
const modes = { live: '正式', test: '测试' }
const kinds = { payment: '支付', refund: '退款', other: '其他' }
const failure = '未取到完整账单。请核对商户、读取权限、币种、明细金额和网络，再重新核对。'

type Report = NonNullable<Awaited<ReturnType<typeof reconciliationReport>>>
type Run = NonNullable<Report['run']>

function Overview({ run }: { run: Run }) {
  const { summary, provider } = run
  const airwallex = provider === 'airwallex'
  return <section className="stack panel">
    <h2>{run.day} · {providers[provider]} {modes[run.mode]}账单</h2>
    <p className="muted">管理员 #{run.actor} · {time(run.at)} · 批次 {run.id}</p>
    {summary ? <>
      <p><strong>{summary.differences - run.reviewed} 项待处理</strong> · 共 {summary.differences} 项差异 · 渠道 {summary.transactions} 笔，{run.pages} 页</p>
      {summary.currencies && <p>结算币种 {summary.currencies.join('、')}。只计入当天已结算的流水。</p>}
      <p>本地确认 {summary.local.count} 笔 · CNY 支付 {summary.local.payments} · 退款 {summary.local.refunds}</p>
      {summary.balances.map(total => <p key={total.currency}>
        {providers[provider]} {total.currency.toUpperCase()} · 支付 {total.payments} · 退款 {total.refunds} · 其他 {total.other} · 手续费 {total.fees}{airwallex && ` · 税费 ${total.taxes}`} · 净额 {total.net}
      </p>)}
      <p className="muted">按最小货币单位计，人民币为分。{airwallex ? '结算可能晚于支付或退款。净额已扣除手续费和相关税费。' : '净额含提现等其他变动，含尚未可用的余额。'}银行到账请另查。</p>
    </> : <p role="alert" className="error">{failure}</p>}
  </section>
}

function Details({ report, page, pending }: { report: Report; page: number; pending: boolean }) {
  const { run, items } = report
  if (!run || !items) return null
  const airwallex = run.provider === 'airwallex'
  return <>
    <Overview run={run} />
    {run.summary && <>
      <nav className={styles.filters} aria-label="筛选明细">
        <Link href={`${path}?run=${run.id}`} aria-current={!pending ? 'page' : undefined}>全部明细</Link>
        <Link href={`${path}?run=${run.id}&pending=1`} aria-current={pending ? 'page' : undefined}>待处理</Link>
      </nav>
      {!items.length ? <p className={styles.empty}>
        本页没有{pending ? '待处理的差异' : '明细'}。
        {pending || page > 1 ? <Link href={`${path}?run=${run.id}`}>查看全部明细</Link> : <Link href={path}>返回对账记录</Link>}
      </p> : <div className={styles.records}>
        {items.map(({ id, entry, order, kind, issues, note, actor, at }) => {
          const reference = order?.reference ?? entry?.reference
          const status = note ? '已记录处理' : issues.length ? '待处理' : kind === 'other' ? '单列' : '相符'
          return <RecordRow key={id} title={`${kinds[kind]} · ${entry?.id ?? '仅本地'}`} status={status}
            tone={note || kind === 'other' && !issues.length ? 'neutral' : issues.length ? 'warning' : 'success'}
            meta={reference ? <Link href={`/admin/orders?q=${encodeURIComponent(reference)}`}>查订单 {reference}</Link> : '未关联订单'}>
            {issues.length > 0 && <p className="error">{issues.join('、')}</p>}
            <dl className={styles.transaction}>
              {entry && <>
                <dt>{providers[run.provider]} 账单</dt><dd>{entry.type} · {time(new Date(entry.created * 1000).toISOString())}
                  {!airwallex && (entry.status === 'pending' ? ' · 待可用' : ' · 已可用')}</dd>
                {airwallex && <><dt>结算批次</dt><dd>{entry.batch} · {time(new Date(entry.settledAt * 1000).toISOString())}</dd></>}
                <dt>余额变动</dt><dd>{entry.currency.toUpperCase()} 毛额 {entry.amount} · 手续费 {entry.fee}{airwallex && ` · 税费 ${entry.tax}`} · 净额 {entry.net}</dd>
                <dt>来源编号</dt><dd>{entry.sourceId ?? '无'}</dd>
                {kind !== 'other' && <>
                  <dt>原交易</dt><dd>{entry.sourceCurrency?.toUpperCase()} {entry.sourceAmount ?? '未知'} · {entry.sourceStatus ?? '未知'} · {entry.intent ?? '无支付编号'}</dd>
                  <dt>渠道订单号</dt><dd>{entry.reference ?? '缺失或无效'}</dd>
                </>}
              </>}
              {order && <>
                <dt>本地订单</dt><dd>CNY {order.amount} · {order.status} · {order.intent ?? '无支付编号'}</dd>
                <dt>确认支付</dt><dd>{order.paidAt ? time(order.paidAt) : '未确认'}</dd>
                {kind === 'refund' && <>
                  <dt>本地退款</dt><dd>{order.refundId ?? '无退款编号'} · {order.refundStatus ?? '无记录'}</dd>
                  <dt>确认退款</dt><dd>{order.refundedAt ? time(order.refundedAt) : '未确认'}</dd>
                </>}
              </>}
            </dl>
            {note && at && <p>管理员 #{actor} · {time(at)} · {note}</p>}
            {!!issues.length && !note && <details className={styles.operation}>
              <summary id={`review-${id}`}>记录处理结果<span className="disclosure-icon" aria-hidden="true" /></summary>
              <OperationForm action={reviewAction} aria-labelledby={`review-${id}`}
                failed="未能保存，请核对处理结果、字数和最新状态。">
                <input type="hidden" name="run" value={run.id} />
                <input type="hidden" name="item" value={id} />
                <input type="hidden" name="page" value={page} />
                <input type="hidden" name="pending" value={pending ? '1' : '0'} />
                <p id={`help-${id}`}>先核实原单。保存后不能修改，仅关闭本次差异，不会退款或修改订单。请勿填写个人信息或密钥。</p>
                <label className="field">处理结果（必填，最多 500 字）
                  <WorkspaceNote name="note" rows={2} maxLength={500} required aria-describedby={`help-${id}`} />
                </label>
                <WorkspaceSubmit command="review" className="btn" confirmation={{
                  title: '确认关闭这项差异？',
                  description: `差异 #${id} 的处理结果保存后无法修改。只关闭本批差异，不会退款或修改订单。`,
                  confirmLabel: '确定保存并关闭',
                }}>保存并关闭差异</WorkspaceSubmit>
              </OperationForm>
            </details>}
          </RecordRow>
        })}
      </div>}
    </>}
  </>
}

export default async function ReconciliationPage({ searchParams }: PageProps) {
  const params = await searchParams
  const run = typeof params.run === 'string' ? params.run : ''
  const page = typeof params.page === 'string' && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1
  const pending = !!run && params.pending === '1'
  const report = await reconciliationReport(run, page, pending)
  if (!report) notFound()
  const config = reconciliationConfig()
  const yesterday = lastClosedDay()
  const href = (index: number) => `${path}?page=${index}${run ? `&run=${report.run?.id}` : ''}${pending ? '&pending=1' : ''}`
  return <main className={cn('wrap page', styles.workspace)}>
    <AdminNav section="reconciliation" />
    <section className={cn('stack', styles.content)}>
      <header><h1>渠道对账</h1><p className="muted" id="range">按北京时间 00:00 至次日 00:00 前核对空中云汇结算与本地支付、退款。只查已结束的日期。结算可能跨日。</p></header>
      {run && <Link href={path}>返回对账记录</Link>}
      {params.result === 'saved' && <p role="status" className="notice">已保存处理结果。</p>}
      {params.result === 'failed' && <p role="alert" className="error">核对未完成。请先查看对账记录，再检查数据库或重试。</p>}
      {params.result === 'invalid' && <p role="alert" className="error" id="invalid">请检查空中云汇和结算币种配置，并选择昨天或更早的有效日期。</p>}
      {config ? <form action={runAction} className={cn(styles.tools, styles.search)} aria-label="新建对账" key={run}>
        <label className="field" htmlFor="day">结算日期（必填，{config.currencies.join('、')}）
          <input id="day" type="date" name="day" required min="2010-01-01" max={yesterday} defaultValue={report.run?.day ?? yesterday}
            aria-invalid={params.result === 'invalid'} aria-describedby={params.result === 'invalid' ? 'range invalid' : 'range'} />
        </label>
        <WorkspaceSubmit command="run" className="btn">{`核对空中云汇${modes[config.mode]}账单`}</WorkspaceSubmit>
      </form> : <p className="notice">请先开启空中云汇、配置结算币种并关闭模拟支付，再新建对账。</p>}
      {report.history ? <>
        <h2>对账记录</h2>
        {!report.history.length ? <p className={styles.empty}>
          本页暂无对账记录。
          {page > 1 ? <Link href={path}>返回第一页</Link> : config ? <Link href="#day">选择结算日期</Link> : <Link href="/admin/orders">查看订单</Link>}
        </p> : <div className={styles.records}>
          {report.history.map(row => <RecordRow key={row.id} title={`${row.day} · ${providers[row.provider]} ${modes[row.mode]}`}
            status={row.summary ? `${row.summary.differences - row.reviewed} 项待处理` : '读取失败'}
            tone={!row.summary ? 'danger' : row.summary.differences > row.reviewed ? 'warning' : 'success'}
            meta={`管理员 #${row.actor} · ${time(row.at)}`}>
            {row.summary && <p>渠道 {row.summary.transactions} 笔 · 本地 {row.summary.local.count} 笔 · 差异 {row.summary.differences} 项</p>}
            <Link href={`${path}?run=${row.id}`}>查看批次 {row.id}</Link>
          </RecordRow>)}
        </div>}
      </> : <Details report={report} page={page} pending={pending} />}
      {(report.more || page > 1) && <nav className={cn('row', styles.pagination)} aria-label="对账分页">
        {page > 1 && <Link className="btn secondary" href={href(page - 1)}>上一页</Link>}
        <span>第 {page} 页</span>
        {report.more && <Link className="btn secondary" href={href(page + 1)}>下一页</Link>}
      </nav>}
    </section>
  </main>
}
