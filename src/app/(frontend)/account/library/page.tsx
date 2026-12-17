import Image from 'next/image'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { readerLibrary } from '@/packages/reading/library'
import { requireUser } from '@/packages/identity/session'
import { AccountNav } from '../AccountNav'
import { beijingTime, price } from '../format'
import styles from '../account.module.css'

export const metadata = { title: 'My library', robots: { index: false } }

const labels = {
  restricted: 'Content unavailable',
  expired: 'Expired',
  revoked: 'Inactive',
  scheduled: 'Upcoming',
  expiring: 'Expiring soon',
  active: 'Available to read',
}

export default async function LibraryPage() {
  const user = await requireUser('/account/library')
  const entries = await readerLibrary(user.id)
  const readable = entries.filter((entry) => entry.readable).length
  return (
    <main className={cn('wrap page', styles.shell, 'stack')}>
      <header className={styles.pageHead}>
        <div>
          <p className={styles.kicker}>Reader account</p>
          <h1>My library</h1>
        </div>
        {entries.length > 0 && (
          <div className={styles.headMeta}>
            <p className={styles.count}><strong>{entries.length}</strong> {entries.length === 1 ? 'knowledge base' : 'knowledge bases'} · <strong>{readable}</strong> available to read</p>
            <p className="muted">All times are in Beijing time. Subscriptions don’t renew automatically.</p>
          </div>
        )}
      </header>
      <AccountNav current="library" />
      {!entries.length ? (
        <section className={cn(styles.empty, 'stack')}>
          <p className={styles.kicker}>Start reading</p>
          <h2>No subscriptions yet</h2>
          <p className="muted">Your subscriptions will appear here.</p>
          <div className="row"><Link className="btn primary" href="/#explore">Browse knowledge bases</Link></div>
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
                <p className="muted">This knowledge base is unavailable. Try again later.</p>
              ) : entry.state === 'revoked' ? (
                <p className="muted">Your access has ended. Check the status in My orders.</p>
              ) : (
                <p className="muted">
                  {entry.state === 'scheduled' ? <><time dateTime={entry.startsAt}>{beijingTime(entry.startsAt)}</time> to </> : 'Expires '}
                  <time dateTime={entry.endsAt}>{beijingTime(entry.endsAt)}</time>
                </p>
              )}
              {entry.queued.map(({ start, end }) => (
                <p key={start}>Next term · {beijingTime(start)} through {beijingTime(end)}</p>
              ))}
              {entry.recent && (
                <p id={`recent-${entry.baseId}`}>Last read “{entry.recent.title}” · <time dateTime={entry.recent.openedAt}>{beijingTime(entry.recent.openedAt)}</time></p>
              )}
              {entry.updates > 0 && <p className={styles.updates}>{entry.updates} new {entry.updates === 1 ? 'note' : 'notes'}</p>}
              {(entry.readable || entry.terms.length > 0) && (
                <div className={styles.actions}>
                  {entry.readable && (
                    <div className="row">
                      <Link className="btn" prefetch={false} aria-describedby={entry.recent ? `recent-${entry.baseId}` : undefined}
                        href={entry.recent ? `/kb-note/${entry.recent.id}` : `/kb-profile/${entry.baseId}`}>
                        {entry.recent ? 'Continue reading' : 'Start reading'}
                      </Link>
                      {entry.recent && (
                        <Link className="btn secondary" href={`/kb-profile/${entry.baseId}?returnTo=${encodeURIComponent(`/kb-note/${entry.recent.id}`)}`}>
                          View contents
                        </Link>
                      )}
                    </div>
                  )}
                  {entry.terms.length > 0 && (
                    <div className={cn('row', styles.renewals)}>
                      {entry.terms.map(({ days, amount }) => (
                        <Link className="btn secondary" key={days} href={`/checkout/${entry.baseId}?termDays=${days}`}>
                          Renew for {days} days · {price(amount)}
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
