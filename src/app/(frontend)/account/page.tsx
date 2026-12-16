import Image from 'next/image'
import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { sections } from './AccountNav'
import { AccountRedirect } from './AccountRedirect'
import styles from './account.module.css'

export const metadata = { title: '账户中心', robots: { index: false } }

const tones = [styles.toneBlue, styles.toneSand, styles.toneCoral]

export default async function AccountPage() {
  const user = await viewer()
  return (
    <main className={`wrap page ${styles.shell} stack`}>
      <AccountRedirect signedIn={Boolean(user)} />
      <header className={styles.hero}>
        <div className={`${styles.heroCopy} stack`}>
          <p className={styles.kicker}>读者账户</p>
          <h1>账户中心</h1>
          {user ? (
            <>
              <p className={styles.lead} role="status">正在打开「我的知识库」…</p>
              <div className="row">
                <Link className="btn primary" href="/account/library">打开我的知识库</Link>
              </div>
            </>
          ) : (
            <>
              <p className={styles.lead}>登录后可查看订阅的知识库、订单和个人资料。</p>
              <div className="row">
                <Link className="btn primary" href="/login?returnTo=%2Faccount%2Flibrary">登录</Link>
                <Link className="btn secondary" href="/login?mode=register">新用户注册</Link>
              </div>
            </>
          )}
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <Image className={styles.heroImg} src="/clay/reading.webp" alt="" width={1200} height={900} unoptimized />
        </div>
      </header>
      <nav className={styles.index} aria-label="读者账户">
        {sections.map(({ id, title, description }, index) => (
          <Link className={`${styles.indexCard} ${tones[index % tones.length]}`} href={`/account/${id}`} key={id}>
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
