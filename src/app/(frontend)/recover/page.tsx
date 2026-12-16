import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { safeReturnTo } from '@/lib/identity'
import { emailMode } from '@/lib/email-provider'
import { sandboxPhone } from '@/lib/sandbox-recovery'
import { VerificationForm } from '../_identity/Forms'
import { AuthLayout } from '../_identity/AuthLayout'
import styles from '../_identity/identity.module.css'

export const metadata = { title: '设置或找回密码', robots: { index: false } }

export default async function RecoverPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const returnTo = safeReturnTo(params.returnTo ?? params.redirect, '/account/orders')
  const user = await viewer()
  const mode = emailMode()
  const sandbox = mode === 'sandbox'
  const demo = sandbox && params.intent === 'setup'
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>密码与验证</p>
        <h1 id="auth-heading">{params.intent === 'setup' ? '设置密码' : '找回密码'}</h1>
        <p className="muted">{demo ? '仅限本机演示号。' : '请验证账户邮箱。旧手机号账户需先登录，在个人资料里绑定邮箱。'}</p>
      </header>
      {mode !== 'disabled' && !user ? (
        <>
          {sandbox && <p className="notice">
            本地模拟验证，验证码会显示在本页，不会发送邮件。
          </p>}
          <p className="muted">设置新密码后，其他设备需要重新登录。</p>
          <VerificationForm key={demo ? 'phone' : 'email'} returnTo={returnTo} purpose="recover"
            sandbox={sandbox} phone={demo ? sandboxPhone.slice(3) : ''} />
        </>
      ) : (
        <>
          <p className="notice">{user ? '当前已登录。请退出账户后再找回密码。' : '邮箱验证暂不可用，请稍后再试。'}</p>
          <Link className="btn primary" href={user ? returnTo : `/login?returnTo=${encodeURIComponent(returnTo)}`}>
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
    </AuthLayout>
  )
}
