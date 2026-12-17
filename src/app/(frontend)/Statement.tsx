import Link from 'next/link'
import { cn } from '@/lib/cn'
import { fen, percent, type myStatement } from '@/packages/earnings/statement'
import { localDate } from './payment/flow'
import styles from './earnings.module.css'

export function Statement({ statement, href, sandbox, admin = false }: {
  statement: Awaited<ReturnType<typeof myStatement>>; href: string; sandbox: boolean; admin?: boolean
}) {
  const { totals, entries, next, settlements } = statement
  const columns = admin
    ? ['订单', '入账时间', '成交金额', '创作者比例', '创作者收益', '平台分成']
    : ['Order', 'Posted', 'Order amount', 'Creator share', 'Creator earnings', 'Platform share']
  const balance = totals.earned - totals.paid
  return <>
    <section className={cn('panel stack', styles.overview)} aria-labelledby="revenue-title">
      <h2 id="revenue-title">{sandbox ? (admin ? '模拟收益' : 'Demo earnings') : process.env.OKB_ENV === 'staging' || process.env.OKB_LOCAL === '1'
        ? (admin ? '测试收益' : 'Test earnings') : (admin ? '订阅收益' : 'Subscription earnings')}</h2>
      <dl className={styles.stats}>
        <div><dt>{admin ? '成交净额' : 'Net sales'}</dt><dd>{fen(totals.gross)}</dd></div>
        <div><dt>{admin ? '创作者收益' : 'Creator earnings'}</dt><dd>{fen(totals.earned)}</dd></div>
        <div><dt>{admin ? '已登记结算' : 'Settlements recorded'}</dt><dd>{fen(totals.paid)}</dd></div>
        <div><dt>{balance < 0 ? (admin ? '待抵扣' : 'Balance to offset') : (admin ? '未结算' : 'Unsettled')}</dt><dd>{fen(Math.abs(balance))}</dd></div>
      </dl>
      <p className="muted">{admin ? '已扣除全额退款。每笔按下单时的分成比例计算，四舍五入到分。渠道手续费由平台承担。' : 'Full refunds are deducted. Each share uses the rate at checkout, rounded to the nearest cent. The platform covers processing fees.'}</p>
      {sandbox && <p className="notice">{admin ? '模拟订单仅供演示，不计入真实结算。' : 'Demo orders are for illustration only and are excluded from settlements.'}</p>}
      {balance < 0 && <p className="notice">{admin ? '已结算的订单发生退款，后续收益将先抵扣差额。' : 'Refunds on settled orders are deducted from future earnings.'}</p>}
      {totals.unsettled > 0 && <p className="notice" role="status">{admin ? '存在待核实的退款或异常，结算暂缓。' : 'Settlements are on hold while a refund or discrepancy is reviewed.'}{admin && <Link href="/admin/orders">核对订单</Link>}</p>}
    </section>
    <section className="panel stack">
      <h2>{admin ? '收益明细' : 'Earnings details'}</h2>
      {entries.length ? <div className={styles.scroll} role="region" aria-label={admin ? '按时间查看收益流水' : 'View earnings by date'} tabIndex={0}>
        <table className={styles.table}>
          <caption>{admin ? '人民币 · 北京时间 · 按入账时间倒序' : 'CNY · Beijing time · Most recent first'}</caption>
          <thead><tr>{columns.map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{entries.map(row => <tr key={row.id}>
            <th scope="row">{row.kind === 'sale' ? (admin ? '订阅' : 'Subscription') : (admin ? '退款冲销' : 'Refund reversal')} · {row.title}
              {!sandbox && <small> · {row.provider === 'stripe' ? (admin ? 'Stripe 历史订单' : 'Legacy Stripe order') : 'Airwallex'}</small>}
              <code>{row.reference}</code></th>
            <td><span aria-hidden="true">{columns[1]}</span><time dateTime={row.at}>{localDate(row.at, admin)}</time></td>
            <td><span aria-hidden="true">{columns[2]}</span>{fen(row.gross)}</td>
            <td><span aria-hidden="true">{columns[3]}</span>{percent(row.bps)}</td>
            <td><span aria-hidden="true">{columns[4]}</span><strong>{fen(row.creatorAmount)}</strong></td>
            <td><span aria-hidden="true">{columns[5]}</span>{fen(row.platformAmount)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="muted">
        {totals.throughEntry ? <>{admin ? '没有更早的记录。' : 'No earlier entries.'}<Link href={href} prefetch={false}>{admin ? '返回最新记录' : 'Back to latest entries'}</Link></>
          : <>{admin ? '暂无收益记录。' : 'No earnings yet.'}{admin ? <Link href="/admin/orders">查看订单</Link> : <Link href="/creator-dashboard">Back to creator dashboard</Link>}</>}
      </p>}
      {entries.length > 0 && (next || entries[0].id !== totals.throughEntry) && (
        <nav className="row" aria-label={admin ? '收益翻页' : 'Earnings pagination'}>
          {entries[0].id !== totals.throughEntry && <Link className="btn secondary" href={href} prefetch={false}>{admin ? '最新记录' : 'Latest entries'}</Link>}
          {next && <Link className="btn secondary" href={`${href}&before=${next}`} prefetch={false}>{admin ? '更早记录' : 'Earlier entries'}</Link>}
        </nav>
      )}
    </section>
    {settlements.length > 0 && <section className="panel stack">
      <h2>{admin ? '最近结算' : 'Recent settlements'}</h2>
      <ul className={styles.settlements}>
        {settlements.map(item => <li key={item.id}>
          <span>{admin ? '结算 #' : 'Settlement #'}{item.id} · <time dateTime={item.at}>{localDate(item.at, admin)}</time> {admin ? '· 截至流水 #' : '· Through entry #'}{item.throughEntry}</span>
          <strong>{fen(item.amount)}</strong>
        </li>)}
      </ul>
    </section>}
  </>
}

export function cursor(input: string | string[] | undefined) {
  return typeof input === 'string' && /^[1-9]\d{0,14}$/.test(input) ? Number(input) : Number.MAX_SAFE_INTEGER
}
