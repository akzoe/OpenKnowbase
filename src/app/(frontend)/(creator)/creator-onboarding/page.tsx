import Image from 'next/image'
import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { myTerms, percent } from '@/lib/earnings'
import { CreatorForm } from '../CreatorForm'
import styles from '../creator.module.css'

export const metadata = { title: 'Become a creator' }

export default async function Onboarding() {
  const user = await viewer()
  const terms = user?.role === 'reader' ? await myTerms() : null
  return <div className={styles.onboard}>
    <header className={cn('stack', styles.onboardCopy)}>
      <span className="eyebrow">Creator</span>
      <h1>Become a creator</h1>
      <p>Organize your notes into a knowledge base you can keep updating for readers.</p>
    </header>
    <div className={styles.guide}>
      <ol className={styles.steps}>
        <li><strong>Apply</strong><p>During the pilot, applications are by invitation. Once invited, submit your public profile for review.</p></li>
        <li><strong>Create a knowledge base</strong><p>Make each note public or reserve it for subscribers.</p></li>
        <li><strong>Pricing and sales</strong><p>Set prices for 30-day or 365-day subscriptions. Start selling once your listing is approved.</p></li>
      </ol>
      <figure className={styles.onboardFigure}>
        <Image src="/illustrations/publishing.svg" alt=""
          width={480} height={360} unoptimized />
      </figure>
    </div>
    <section className={cn('panel stack', styles.apply)}>
      {!user ? <>
        <h2>Check invitation</h2><p>Sign in to your invited account to see your revenue share and application status.</p>
        <Link className="btn primary" href="/login?returnTo=/creator-onboarding">Sign in to apply</Link>
      </> : user.role === 'creator' ? <>
        <h2>You’re already a creator</h2><Link className="btn primary" href="/creator-dashboard">Open dashboard</Link>
      </> : user.role === 'admin' ? <>
        <h2>Administrator account</h2><Link className="btn primary" href="/admin/users">Review creator applications</Link>
      </> : !terms ? <>
        <h2>No invitation yet</h2>
        <p>During the pilot, only invited readers can apply. Give the team your account ID #{user.id} and return here once your invitation is confirmed.</p>
        <Link href="/">Back to home</Link>
      </> : user.creatorRequested ? <>
        <h2>Application submitted</h2><p role="status">An administrator will review your application. Once approved, open Creator to access your dashboard.</p>
        <Link href="/account/profile">View profile</Link>
      </> : <>
        <h2>Apply to become a creator</h2>
        <p className="muted">All fields are required and will appear on your creator page after approval.</p>
        <p className="notice">Invitation #{terms.id} · Your share of each order is {percent(terms.bps)}. A full refund reverses your earnings for that order. The platform covers processing fees.</p>
        <CreatorForm command={{ type: 'apply', invitation: terms.id }} label="Creator application" primary="Apply">
          <label className="field" htmlFor="displayName">Display name
            <input name="displayName" id="displayName" defaultValue={user.displayName || ''} maxLength={40} required />
          </label>
          <div className="field">
            <label htmlFor="username">Username</label>
            <span className="muted" id="handle-hint">{user.username
              ? 'This is your account username. You can change it in your profile.'
              : 'Used in your profile URL. Enter 2–30 letters, digits or underscores, including at least one non-digit.'}</span>
            <input name="username" id="username" defaultValue={user.username || ''} readOnly={!!user.username}
              aria-describedby="handle-hint" pattern="(?![0-9]+$)[A-Za-z0-9_]{2,30}" title="Use 2–30 letters, digits or underscores, including at least one non-digit"
              required autoCapitalize="none" spellCheck={false} />
          </div>
          <label className="field" htmlFor="bio">Creator bio
            <textarea name="bio" id="bio" rows={4} maxLength={300} required defaultValue={user.bio || ''}
              placeholder="Describe your expertise and what you plan to share" />
          </label>
          <div className={styles.agreement}>
            <label htmlFor="agree">
              <input type="checkbox" name="agree" id="agree" value="yes" required aria-describedby="creator-agreement" />
              I’ve read and agree to
            </label>
            <Link id="creator-agreement" href="/legal/creator" target="_blank">the Creator Agreement</Link>
          </div>
        </CreatorForm>
      </>}
    </section>
  </div>
}
