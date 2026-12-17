import Image from 'next/image'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { readerLibrary } from '@/lib/account-library'
import { requireUser } from '@/lib/auth'
import { AccountNav } from '../AccountNav'
import { beijingTime, price } from '../format'
import styles from '../account.module.css'

export const metadata = { title: '我的知识库', robots: { index: false } }

const labels = {
  restricted: '内容暂不可用',
  expired: '已到期',
  revoked: '已失效',
  scheduled: '待生效',
  expiring: '即将到期',
  active: '可阅读',
}

export default async function LibraryPage() {
  const user = await requireUser('/account/library')
  const entries = await readerLibrary(user.id)
  const readable = entries.filter((entry) => entry.readable).length
  return (
    <main className={cn('wrap page', styles.shell, 'stack')}>
      <header className={styles.pageHead}>
        <div>
          <p className={styles.kicker}>读者账户</p>
          <h1>我的知识库</h1>
        </div>
        {entries.length > 0 && (
          <div className={styles.headMeta}>
            <p className={styles.count}>共 <strong>{entries.length}</strong> 个知识库 · <strong>{readable}</strong> 个可阅读</p>
            <p className="muted">以下均为北京时间，订阅到期后不会自动扣款。</p>
          </div>
        )}
      </header>
      <AccountNav current="library" />
      {!entries.length ? (
        <section className={cn(styles.empty, 'stack')}>
          <p className={styles.kicker}>开始阅读</p>
          <h2>你还没有订阅知识库</h2>
          <p className="muted">订阅知识库后，它会出现在这里。</p>
          <div className="row"><Link className="btn primary" href="/#explore">浏览知识库</Link></div>
        </section>
      ) : null}
      <div className={styles.books}>
        {entries.map((entry) => (
          <article className={styles.book} key={entry.baseId} id={`base-${entry.baseId}`} aria-labelledby={`book-${entry.baseId}`}>
            {entry.cover && (
              <Image alt="" src={entry.cover} className={styles.cover} width={720} height={324} unoptimized />
            )}
            <div className={styles.bookBody}>
              <div className={styles.titleRow}>
                <h2 id={`book-${entry.baseId}`}>{entry.title}</h2>
                <span className={styles.state} data-state={entry.state}>{labels[entry.state]}</span>
              </div>
              {entry.state === 'restricted' ? (
                <p className="muted">此知识库暂时无法打开，请稍后再试。</p>
              ) : entry.state === 'revoked' ? (
                <p className="muted">阅读权限已结束，可在「我的订单」查看订单状态。</p>
              ) : (
                <p className="muted">
                  {entry.state === 'scheduled' && <><time dateTime={entry.startsAt}>{beijingTime(entry.startsAt)}</time> 生效，</>}
                  <time dateTime={entry.endsAt}>{beijingTime(entry.endsAt)}</time> 到期
                </p>
              )}
              {entry.queued.map(({ start, end }) => (
                <p key={start}>下一期从 {beijingTime(start)} 至 {beijingTime(end)}</p>
              ))}
              {entry.recent && (
                <p id={`recent-${entry.baseId}`}>最近阅读《{entry.recent.title}》 · <time dateTime={entry.recent.openedAt}>{beijingTime(entry.recent.openedAt)}</time></p>
              )}
              {entry.updates > 0 && <p className={styles.updates}>新增 {entry.updates} 篇笔记</p>}
              {(entry.readable || entry.terms.length > 0) && (
                <div className={styles.actions}>
                  {entry.readable && (
                    <div className="row">
                      <Link className="btn" prefetch={false} aria-describedby={entry.recent ? `recent-${entry.baseId}` : undefined}
                        href={entry.recent ? `/kb-note/${entry.recent.id}` : `/kb-profile/${entry.baseId}`}>
                        {entry.recent ? '继续阅读' : '开始阅读'}
                      </Link>
                      {entry.recent && (
                        <Link className="btn secondary" href={`/kb-profile/${entry.baseId}?returnTo=${encodeURIComponent(`/kb-note/${entry.recent.id}`)}`}>
                          查看目录
                        </Link>
                      )}
                    </div>
                  )}
                  {entry.terms.length > 0 && (
                    <div className={cn('row', styles.renewals)}>
                      {entry.terms.map(({ days, amount }) => (
                        <Link className="btn secondary" key={days} href={`/checkout/${entry.baseId}?termDays=${days}`}>
                          续订 {days} 天 · {price(amount)}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
