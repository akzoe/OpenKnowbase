import Link from 'next/link'
import { viewer } from '@/packages/identity/session'
import { safeReturnTo } from '@/packages/identity/addresses'
import { recoveryOptions } from '@/packages/verification/channels'
import { VerificationForm } from '../_identity/Forms'
import { AuthLayout } from '../_identity/AuthLayout'
import styles from '../_identity/identity.module.css'

export const metadata = { title: 'Set or reset password', robots: { index: false } }

export default async function RecoverPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const returnTo = safeReturnTo(params.returnTo ?? params.redirect, '/account/orders')
  const user = await viewer()
  const { enabled, sandbox, demoPhone } = recoveryOptions(params.intent)
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>Password and verification</p>
        <h1 id="auth-heading">{params.intent === 'setup' ? 'Set password' : 'Reset password'}</h1>
        <p className="muted">{demoPhone ? 'Local demo numbers only.' : 'Verify your account email. For older phone accounts, sign in first and link your email in Profile.'}</p>
      </header>
      {enabled && !user ? (
        <>
          {sandbox && <p className="notice">
            Local demo codes appear on this page. No email will be sent.
          </p>}
          <p className="muted">After resetting your password, sign in again on other devices.</p>
          <VerificationForm key={demoPhone ? 'phone' : 'email'} returnTo={returnTo} purpose="recover"
            sandbox={sandbox} phone={demoPhone} />
        </>
      ) : (
        <>
          <p className="notice">{user ? 'Sign out before resetting your password.' : 'Email verification is unavailable. Try again later.'}</p>
          <Link className="btn primary" href={user ? returnTo : `/login?returnTo=${encodeURIComponent(returnTo)}`}>
            {user ? 'Continue' : 'Sign in with your password'}
          </Link>
        </>
      )}
      <nav className={styles.links} aria-label="Account help">
        <Link href={user ? '/account/profile' : `/login?returnTo=${encodeURIComponent(returnTo)}`}>
          {user ? 'Profile' : 'Back to sign-in'}
        </Link>
        <Link href="/orders/lookup">Find orders</Link>
      </nav>
    </AuthLayout>
  )
}
