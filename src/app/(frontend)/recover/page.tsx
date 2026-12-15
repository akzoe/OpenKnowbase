import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { safeReturnTo } from '@/lib/identity'
import { sandboxPhone, sandboxRecoveryEnabled } from '@/lib/sandbox-recovery'
import { RecoveryForm } from '../_identity/Forms'
import styles from '../_identity/identity.module.css'

export const metadata = { title: '设置或找回密码', robots: { index: false } }

export default async function RecoverPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const returnTo = safeReturnTo(params.returnTo ?? params.redirect, '/account/orders')
  const user = await viewer()
  const previewPhone = sandboxPhone.slice(3)
  return (
    <main className={`wrap page ${styles.frame}`}>
      <div className="panel stack">
        <header className={styles.heading}>
          <h1 id="auth-heading">{params.intent === 'setup' ? '设置密码' : '找回密码'}</h1>
          <p className="muted">设置新密码前，需要验证购买时使用的手机号。</p>
        </header>
        {sandboxRecoveryEnabled() && !user ? (
          <>
            <p className="notice">
              本地预览仅支持共用测试号码 {previewPhone}。验证码会显示在本页，不会发送短信。
              使用该号码购买的测试订单也会出现在此账户中。
            </p>
            <RecoveryForm returnTo={returnTo} phone={previewPhone} />
          </>
        ) : (
          <>
            <p className="notice">短信验证暂不可用，请稍后再试。已登录的账户仍可查看订单。</p>
            <Link className="btn" href={user ? returnTo : `/login?returnTo=${encodeURIComponent(returnTo)}`}>
              {user ? '继续访问' : '使用已有密码登录'}
            </Link>
          </>
        )}
        <nav className={styles.links} aria-label="账户帮助">
          <Link href={user ? '/account/profile' : `/login?returnTo=${encodeURIComponent(returnTo)}`}>
            {user ? '个人资料' : '返回登录'}
          </Link>
          <Link href="/orders/lookup">查询订单</Link>
        </nav>
      </div>
    </main>
  )
}
