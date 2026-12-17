import Image from 'next/image'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { viewer } from '@/packages/identity/session'
import { sections } from './AccountNav'
import { AccountRedirect } from './AccountRedirect'
import styles from './account.module.css'

export const metadata = { title: 'Account', robots: { index: false } }

export default async function AccountPage() {
  const user = await viewer()
  return (
    <main className={cn('wrap page', styles.shell, 'stack')}>
      <AccountRedirect signedIn={Boolean(user)} />
      <header className={styles.hero}>
        <div className={cn(styles.heroCopy, 'stack')}>
          <p className={styles.kicker}>Reader account</p>
          <h1>Account</h1>
          {user ? (
            <>
              <p className={styles.lead} role="status">Opening My library…</p>
              <div className="row">
                <Link className="btn primary" href="/account/library">Open My library</Link>
              </div>
            </>
          ) : (
            <>
              <p className={styles.lead}>Sign in to see your subscriptions, orders and profile.</p>
              <div className="row">
                <Link className="btn primary" href="/login?returnTo=%2Faccount%2Flibrary">Sign in</Link>
                <Link className="btn secondary" href="/login?mode=register">Create account</Link>
              </div>
            </>
          )}
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <Image className={styles.heroImg} src="/illustrations/reading.svg" alt="" width={480} height={360} unoptimized />
        </div>
      </header>
      <nav className={styles.index} aria-label="Reader account">
        {sections.map(({ id, title, description }) => (
          <Link className={styles.indexCard} href={`/account/${id}`} key={id}>
            <div className={styles.indexTop}>
              <span className={styles.indexArrow} aria-hidden="true">↗</span>
            </div>
            <div>
              <h2>{title}</h2>
              <span className={styles.indexDesc}>{description}</span>
            </div>
          </Link>
        ))}
      </nav>
    </main>
  )
}
