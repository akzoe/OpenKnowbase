import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { safeReturnTo } from '@/lib/identity'
import { LoginForm } from '../_identity/Forms'
import { AuthLayout } from '../_identity/AuthLayout'
import styles from '../_identity/identity.module.css'

export const metadata = { title: '登录', robots: { index: false } }

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const target = params.returnTo ?? params.redirect
  const returnTo = safeReturnTo(target)
  if (await viewer()) redirect(returnTo)
  const recoverTarget = safeReturnTo(target, '/account/orders')
  const intent = returnTo.startsWith('/checkout/') ? '登录后继续订阅'
    : returnTo.startsWith('/kb-note/') ? '登录后继续阅读' : '登录'
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>读者登录</p>
        <h1 id="auth-heading">{intent}</h1>
        <p className="muted">使用购买时的手机号，管理知识库订阅、订单和创作内容。</p>
      </header>
      <LoginForm returnTo={returnTo} />
      <nav className={styles.links} aria-label="登录帮助">
        <Link href={`/recover?returnTo=${encodeURIComponent(recoverTarget)}`}>找回密码</Link>
        <Link href="/orders/lookup">查询订单</Link>
      </nav>
    </AuthLayout>
  )
}
