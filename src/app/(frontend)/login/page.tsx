import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { safeReturnTo } from '@/lib/identity'
import { emailMode } from '@/lib/email-provider'
import { SocialLogin } from './SocialLogin'
import { LoginForm, VerificationForm } from '../_identity/Forms'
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
  const register = params.mode === 'register'
  const mode = emailMode()
  const legacy = params.mode === 'phone'
  const action = register ? '注册' : '登录'
  const intent = returnTo.startsWith('/checkout/') ? `${action}后继续订阅`
    : returnTo.startsWith('/kb-note/') ? `${action}后继续阅读` : action
  const switchMode = `/login?${register ? '' : 'mode=register&'}returnTo=${encodeURIComponent(returnTo)}`
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>读者{action}</p>
        <h1 id="auth-heading">{intent}</h1>
        <p className="muted">{register
          ? '请用自己的邮箱收取验证码并设置密码。未满 14 周岁请勿注册。已有手机号账户的读者，请先用手机号登录，在个人资料里绑定邮箱。'
          : legacy ? '仅供已有手机号账户使用。登录后可在个人资料里绑定邮箱，保留原订单和订阅。'
          : '使用原账户登录，继续阅读和管理订阅。'}</p>
      </header>
      {!register ? (
        <LoginForm key={legacy ? 'phone' : 'email'} returnTo={returnTo} legacy={legacy} />
      ) : mode === 'disabled' ? (
        <p className="notice">邮箱验证暂不可用。已有账户可用密码登录。</p>
      ) : (
        <>
          {mode === 'sandbox' && <p className="notice">本地模拟验证，验证码会显示在本页，不会发送邮件。</p>}
          <VerificationForm returnTo={returnTo} purpose="register" sandbox={mode === 'sandbox'} />
        </>
      )}
      <SocialLogin returnTo={returnTo} />
      <nav className={styles.links} aria-label="登录帮助">
        <Link href={`/login?${legacy ? '' : 'mode=phone&'}returnTo=${encodeURIComponent(returnTo)}`}>
          {legacy ? '邮箱登录' : '手机号登录'}
        </Link>
        <Link href={switchMode}>{register ? '已有账户？登录' : '新用户注册'}</Link>
        <Link href={`/recover?returnTo=${encodeURIComponent(recoverTarget)}`}>找回密码</Link>
        <Link href="/orders/lookup">查询订单</Link>
      </nav>
    </AuthLayout>
  )
}
