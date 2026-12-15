import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { sections } from './AccountNav'
import { AccountRedirect } from './AccountRedirect'
import styles from './account.module.css'

export const metadata = { title: '账户中心', robots: { index: false } }

export default async function AccountPage() {
  const user = await viewer()
  return (
    <main className="wrap page stack">
      <AccountRedirect signedIn={Boolean(user)} />
      <h1>账户中心</h1>
      {user ? (
        <div className="row">
          <span role="status">正在打开书架…</span>
          <Link className="btn secondary" href="/account/library">打开书架</Link>
        </div>
      ) : (
        <>
          <p className="muted">登录后可访问自己的书架、订单和资料。</p>
          <div className="row">
            <Link className="btn" href="/login?returnTo=%2Faccount%2Flibrary">登录</Link>
            <Link className="btn secondary" href="/orders/lookup">手机号查订单</Link>
          </div>
        </>
      )}
      <nav className={styles.index} aria-label="读者账户">
        {sections.map(({ id, title, description }) => (
          <Link className="panel stack" href={`/account/${id}`} key={id}>
            <h2>{title} <span aria-hidden="true">→</span></h2>
            <p className="muted">{description}</p>
          </Link>
        ))}
      </nav>
    </main>
  )
}
