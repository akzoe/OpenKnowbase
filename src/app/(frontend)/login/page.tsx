import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { safeReturnTo } from '@/packages/identity/addresses'
import { emailMode } from '@/packages/verification/channels'
import { SocialLogin } from './SocialLogin'
import { LoginForm, VerificationForm } from '../_identity/Forms'
import { AuthLayout } from '../_identity/AuthLayout'
import styles from '../_identity/identity.module.css'

export const metadata = { title: 'Sign in', robots: { index: false } }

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
  const action = register ? 'Register' : 'Sign in'
  const intent = returnTo.startsWith('/checkout/') ? `${action} to continue subscribing`
    : returnTo.startsWith('/kb-note/') ? `${action} to continue reading` : action
  const switchMode = `/login?${register ? '' : 'mode=register&'}returnTo=${encodeURIComponent(returnTo)}`
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>Reader account</p>
        <h1 id="auth-heading">{intent}</h1>
        <p className="muted">{register
          ? 'Use your own email to receive a code and set a password. You must be at least 14 to register. If you have a phone account, sign in by phone first and link an email in Profile.'
          : legacy ? 'For existing phone accounts only. Sign in and link your email in Profile to keep your orders and subscriptions.'
          : 'Sign in to keep reading and manage your subscriptions.'}</p>
      </header>
      {!register ? (
        <LoginForm key={legacy ? 'phone' : 'email'} returnTo={returnTo} legacy={legacy} />
      ) : mode === 'disabled' ? (
        <p className="notice">Email verification is unavailable. Existing accounts can still sign in with a password.</p>
      ) : (
        <>
          {mode === 'sandbox' && <p className="notice">Local demo codes appear on this page. No email will be sent.</p>}
          <VerificationForm returnTo={returnTo} purpose="register" sandbox={mode === 'sandbox'} />
        </>
      )}
      <SocialLogin returnTo={returnTo} />
      <nav className={styles.links} aria-label="Sign-in help">
        <Link href={`/login?${legacy ? '' : 'mode=phone&'}returnTo=${encodeURIComponent(returnTo)}`}>
          {legacy ? 'Email sign-in' : 'Phone sign-in'}
        </Link>
        <Link href={switchMode}>{register ? 'Already registered? Sign in' : 'Create account'}</Link>
        <Link href={`/recover?returnTo=${encodeURIComponent(recoverTarget)}`}>Reset password</Link>
        <Link href="/orders/lookup">Find orders</Link>
      </nav>
    </AuthLayout>
  )
}
