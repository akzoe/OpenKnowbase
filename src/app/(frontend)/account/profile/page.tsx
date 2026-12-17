import Link from 'next/link'
import { cn } from '@/lib/cn'
import { requireUser } from '@/packages/identity/session'
import { currentAvatar } from '@/packages/avatars/server'
import { emailMode } from '@/packages/verification/channels'
import { normalizeEmail, hasPhoneAddress } from '@/packages/identity/addresses'
import { SocialBindings } from '@/app/(frontend)/login/SocialLogin'
import { AvatarForm } from './AvatarForm'
import { AccountNav } from '../AccountNav'
import { DeleteAccount, ProfileForm, VerificationForm } from '../../_identity/Forms'
import account from '../account.module.css'
import styles from '../../_identity/identity.module.css'

export const metadata = { title: 'Profile', robots: { index: false } }

export default async function ProfilePage() {
  const user = await requireUser('/account/profile')
  const email = normalizeEmail(user.email)
  const mode = emailMode()
  const avatar = await currentAvatar(user.id).catch(() => null)
  const initial = { username: user.username || '', displayName: user.displayName || '', bio: user.bio || '' }
  return (
    <main className={cn('wrap page', account.shell, 'stack')}>
      <header className={account.pageHead}>
        <div>
          <p className={account.kicker}>Reader account</p>
          <h1 id="profile-heading">Profile</h1>
        </div>
      </header>
      <AccountNav current="profile" />
      <div className={styles.profile}>
        <ProfileForm initial={initial} />
        <aside className={cn(styles.side, 'stack')} aria-label="Account details">
          <h2>Account details</h2>
          <AvatarForm initial={avatar} name={initial.displayName || initial.username || 'Reader'} />
          {user.phone && <p>Sign-in phone {user.phone.slice(3, 6)} **** {user.phone.slice(-4)}</p>}
          {email && <p>Sign-in email <bdi>{email}</bdi></p>}
          {user.role !== 'admin' && hasPhoneAddress(user) && (
            <section className="stack">
              <h2 id="bind-heading">Link email</h2>
              <p>Use this email with your existing password to sign in or reset your password. Your orders and subscriptions stay with this account.</p>
              {mode === 'disabled' ? <p className="notice">Email verification is unavailable.</p> : (
                <VerificationForm purpose="bind" returnTo="/account/profile" sandbox={mode === 'sandbox'} />
              )}
            </section>
          )}
          {user.role !== 'admin' && <SocialBindings />}
          {user.role === 'creator' ? (
            <>
              <p className="muted">Your display name and bio appear on your creator page. Changing your username also changes the page URL.</p>
              {user.username && <Link className="btn secondary" href={`/creator-profile/${user.username}`}>View creator page</Link>}
            </>
          ) : (
            <p className="muted">Your sign-in details won’t appear on your public profile.</p>
          )}
          {user.role === 'reader' && <DeleteAccount />}
        </aside>
      </div>
    </main>
  )
}
