import Link from 'next/link'
import { cn } from '@/lib/cn'
import { fen, percent, type myStatement } from '@/lib/earnings'
import { localDate } from './payment/flow'
import styles from './earnings.module.css'

const columns = ['订单', '入账时间', '成交金额', '创作者比例', '创作者收益', '平台分成']

export function Statement({ statement, href, sandbox, admin = false }: {
  statement: Awaited<ReturnType<typeof myStatement>>; href: string; sandbox: boolean; admin?: boolean
}) {
  const { totals, entries, next, settlements } = statement
  const balance = totals.earned - totals.paid
  return <>
    <section className={cn('panel stack', styles.overview)} aria-labelledby="revenue-title">
      <h2 id="revenue-title">{sandbox ? '模拟收益' : process.env.OKB_ENV === 'staging' || process.env.OKB_LOCAL === '1'
        ? '测试收益' : '订阅收益'}</h2>
      <dl className={styles.stats}>
        <div><dt>成交净额</dt><dd>{fen(totals.gross)}</dd></div>
        <div><dt>创作者收益</dt><dd>{fen(totals.earned)}</dd></div>
        <div><dt>已登记结算</dt><dd>{fen(totals.paid)}</dd></div>
        <div><dt>{balance < 0 ? '待抵扣' : '未结算'}</dt><dd>{fen(Math.abs(balance))}</dd></div>
      </dl>
      <p className="muted">已扣除全额退款。每笔按下单时的分成比例计算，四舍五入到分。渠道手续费由平台承担。</p>
      {sandbox && <p className="notice">模拟订单仅供演示，不计入真实结算。</p>}
      {balance < 0 && <p className="notice">已结算的订单发生退款，后续收益将先抵扣差额。</p>}
      {totals.unsettled > 0 && <p className="notice" role="status">存在待核实的退款或异常，结算暂缓。{admin && <Link href="/admin/orders">核对订单</Link>}</p>}
    </section>
    <section className="panel stack">
      <h2>收益明细</h2>
      {entries.length ? <div className={styles.scroll} role="region" aria-label="按时间查看收益流水" tabIndex={0}>
        <table className={styles.table}>
          <caption>人民币 · 北京时间 · 按入账时间倒序</caption>
          <thead><tr>{columns.map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{entries.map(row => <tr key={row.id}>
            <th scope="row">{row.kind === 'sale' ? '订阅' : '退款冲销'} · {row.title}
              {!sandbox && <small> · {row.provider === 'stripe' ? 'Stripe 历史订单' : 'Airwallex'}</small>}
              <code>{row.reference}</code></th>
            <td><span aria-hidden="true">{columns[1]}</span><time dateTime={row.at}>{localDate(row.at)}</time></td>
            <td><span aria-hidden="true">{columns[2]}</span>{fen(row.gross)}</td>
            <td><span aria-hidden="true">{columns[3]}</span>{percent(row.bps)}</td>
            <td><span aria-hidden="true">{columns[4]}</span><strong>{fen(row.creatorAmount)}</strong></td>
            <td><span aria-hidden="true">{columns[5]}</span>{fen(row.platformAmount)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="muted">
        {totals.throughEntry ? <>没有更早的记录。<Link href={href} prefetch={false}>返回最新记录</Link></>
          : <>暂无收益记录。{admin ? <Link href="/admin/orders">查看订单</Link> : <Link href="/creator-dashboard">返回创作工作台</Link>}</>}
      </p>}
      {entries.length > 0 && (next || entries[0].id !== totals.throughEntry) && (
        <nav className="row" aria-label="收益翻页">
          {entries[0].id !== totals.throughEntry && <Link className="btn secondary" href={href} prefetch={false}>最新记录</Link>}
          {next && <Link className="btn secondary" href={`${href}&before=${next}`} prefetch={false}>更早记录</Link>}
        </nav>
      )}
    </section>
    {settlements.length > 0 && <section className="panel stack">
      <h2>最近结算</h2>
      <ul className={styles.settlements}>
        {settlements.map(item => <li key={item.id}>
          <span>结算 #{item.id} · <time dateTime={item.at}>{localDate(item.at)}</time> · 截至流水 #{item.throughEntry}</span>
          <strong>{fen(item.amount)}</strong>
        </li>)}
      </ul>
    </section>}
  </>
}

export function cursor(input: string | string[] | undefined) {
  return typeof input === 'string' && /^[1-9]\d{0,14}$/.test(input) ? Number(input) : Number.MAX_SAFE_INTEGER
}
