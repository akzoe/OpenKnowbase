import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { LookupForm } from '../../_identity/Forms'
import { AuthLayout } from '../../_identity/AuthLayout'
import styles from '../../_identity/identity.module.css'

export const metadata = { title: 'Find orders by phone', robots: { index: false } }

export default async function OrderLookupPage() {
  if (await viewer()) redirect('/account/orders')
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>Guest orders</p>
        <h1 id="lookup-heading">Find orders by phone</h1>
        <p className="muted">Enter the phone number used at checkout to find guest orders with valid receipts in this browser.</p>
      </header>
      <LookupForm />
      <p className="muted">If you switched devices or cleared browser data, sign in to see all orders.</p>
      <Link className="btn secondary" href="/login?returnTo=%2Faccount%2Forders">Sign in to see all orders</Link>
      <nav className={styles.links} aria-label="Order help">
        <Link href="/recover?intent=setup&returnTo=%2Faccount%2Forders">First purchase? Set a password</Link>
        <Link href="/recover?returnTo=%2Faccount%2Forders">Reset password</Link>
      </nav>
    </AuthLayout>
  )
}
