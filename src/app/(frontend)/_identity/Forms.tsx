'use client'

import Link from 'next/link'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import { useActionState, useEffect, useRef, useState } from 'react'
import { bindEmail, closeAccount, login, lookupOrders, recover, saveProfile, type AuthState } from '@/packages/identity/actions'
import { beijingTime, price } from '../account/format'
import { legalVersion } from '@/packages/legal/version'
import { registerReader } from '../login/register'
import styles from './identity.module.css'

function Feedback({ state, id }: { state: AuthState; id?: string }) {
  const error = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (state.error) error.current?.focus() }, [state])
  if (state.error) {
    return <p id={id} className="error" role="alert" ref={error} tabIndex={-1}>{state.error}</p>
  }
  return state.saved ? <p className="notice" role="status">Profile saved.</p> : null
}

function Phone({ initial = '', locked = false }: { initial?: string; locked?: boolean }) {
  const [phone, setPhone] = useState(initial)
  return (
    <div className="field">
      <label htmlFor="phone">Phone number</label>
      <input
        id="phone" name="phone" type="tel" inputMode="tel" autoComplete="username"
        value={phone} readOnly={locked && !!phone} onChange={(event) => setPhone(event.target.value)}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"
        placeholder="Enter a mainland China phone number" maxLength={32} required
      />
    </div>
  )
}

function Email({ locked = false }: { locked?: boolean }) {
  const [email, setEmail] = useState('')
  return (
    <div className="field">
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" inputMode="email" autoComplete="username"
        value={email} readOnly={locked} onChange={(event) => setEmail(event.target.value)}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"
        placeholder="Enter your email address" maxLength={254} required />
    </div>
  )
}

function Password({ setup = false }: { setup?: boolean }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="field">
      <label htmlFor="password">{setup ? 'New password' : 'Password'}</label>
      <div className={styles.secret}>
        <input
          type={visible ? 'text' : 'password'} id="password" name="password" required
          minLength={setup ? 8 : undefined} maxLength={setup ? 128 : 512}
          autoComplete={setup ? 'new-password' : 'current-password'} enterKeyHint="go"
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-describedby={setup ? 'password-hint' : undefined}
        />
        <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-controls="password"
          onClick={() => setVisible((current) => !current)}>
          <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            {visible ? (
              <>
                <path d="M10.7 5.1A10 10 0 0 1 12 5c7 0 10 7 10 7a13 13 0 0 1-1.7 2.7M6.6 6.6A14 14 0 0 0 2 12s3 7 10 7a10 10 0 0 0 5.4-1.6" />
                <path d="M14.1 14.1a3 3 0 0 1-4.2-4.2M3 3l18 18" />
              </>
            ) : (
              <>
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="3" />
              </>
            )}
          </svg>
        </button>
      </div>
      {setup && <small id="password-hint" className="muted">Use 8–128 characters and a password unique to this account.</small>}
    </div>
  )
}

function Consent() {
  const [accepted, setAccepted] = useState(false)
  return (
    <div className={styles.consent}>
      <input type="checkbox" name="consent" id="consent" required checked={accepted}
        onChange={(event) => setAccepted(event.target.checked)} aria-describedby="policies" />
      <p>
        <label htmlFor="consent">I’ve read and agree to</label>{' '}
        <span id="policies">
          <Link href="/legal/terms" target="_blank" rel="noopener">the Terms of Service</Link> and{' '}
          <Link href="/legal/privacy" target="_blank" rel="noopener">the Privacy Policy</Link>
        </span>
      </p>
    </div>
  )
}

export function LoginForm({ returnTo, legacy }: { returnTo: string; legacy: boolean }) {
  const [state, action, pending] = useActionState(login, {})
  return (
    <form className="stack" aria-labelledby="auth-heading" action={action}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {legacy ? <Phone /> : <Email />}
      <Password />
      <Consent />
      <Feedback state={state} />
      <button type="submit" className="btn primary" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}

export function LookupForm() {
  const [state, action, pending] = useActionState(lookupOrders, {})
  return (
    <>
      <form action={action} className="stack" aria-labelledby="lookup-heading">
        <Phone />
        <Consent />
        <Feedback state={state} />
        <button type="submit" className="btn primary" disabled={pending}>{pending ? 'Looking up…' : 'Find orders'}</button>
      </form>
      {!pending && state.orders && (
        <section className={cn(styles.resultList, 'stack')} aria-live="polite" aria-label="Orders on this device">
          {state.orders.length === 0 && <p className="notice">No matching order receipts in this browser. Check your phone number or sign in to see all orders.</p>}
          {state.orders.map((order) => (
            <article className={cn(styles.resultCard, 'stack')} key={order.reference}>
              <h2>{order.title}</h2>
              <p>{order.termDays} days · {price(order.amount)} · {order.status === 'paid' ? 'Paid' : 'Awaiting payment'}</p>
              <p className="muted">{beijingTime(order.createdAt)}<br />Order number <bdi>{order.reference}</bdi></p>
              <Link className="btn secondary" href={`/payment/${order.status === 'paid' ? 'success' : 'qr'}?order=${encodeURIComponent(order.reference)}`}>
                {order.status === 'paid' ? 'View purchase' : 'Continue payment'}
              </Link>
            </article>
          ))}
        </section>
      )}
    </>
  )
}

export function VerificationForm({ returnTo, purpose, sandbox, phone = '' }: {
  returnTo: string; purpose: 'register' | 'recover' | 'bind'; sandbox: boolean; phone?: string
}) {
  const binding = purpose === 'bind'
  const register = purpose === 'register'
  const [state, action, pending] = useActionState(binding ? bindEmail : register ? registerReader : recover, {})
  const verifying = !!state.challenge
  const codeInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (state.challenge && !state.error) codeInput.current?.focus()
  }, [state])
  const submit = verifying ? (binding ? 'Confirm link' : register ? 'Register and sign in' : 'Set password and sign in')
    : (sandbox ? 'Get demo code' : 'Email me a code')
  return (
    <form className="stack" aria-labelledby={binding ? 'bind-heading' : 'auth-heading'} action={action}
      aria-describedby={state.error ? 'verification-error' : undefined}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {register && <input type="hidden" name="legalVersion" value={legalVersion} />}
      <input type="hidden" name="step" value={verifying ? 'verify' : 'request'} />
      {phone ? <Phone initial={phone} locked={verifying || pending} /> : <Email locked={verifying || pending} />}
      {verifying && (
        <>
          <input type="hidden" name="challenge" value={state.challenge} />
          <p className="notice" role="status" id="code-hint">
            {state.previewCode ? <>Demo code <strong>{state.previewCode}</strong></>
              : sandbox ? 'Enter the demo code shown above' : 'Enter the 6-digit code from your email'}. Valid for 5 minutes and one use only.
          </p>
          <div className="field">
            <label htmlFor="code">Verification code</label>
            <input ref={codeInput} id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
              aria-describedby="code-hint" pattern="[0-9]{6}" maxLength={6} required />
          </div>
          {!binding && <Password setup />}
        </>
      )}
      {verifying ? <input type="hidden" name="consent" value="on" /> : <Consent />}
      <Feedback state={state} id="verification-error" />
      <button type="submit" className="btn primary" disabled={pending}>
        {pending ? 'Processing…' : submit}
      </button>
      {verifying && <button type="submit" name="restart" value="yes" formNoValidate
        className="btn secondary" disabled={pending}>Go back to edit or request another code</button>}
    </form>
  )
}

type ProfileFields = { displayName: string; username: string; bio: string }

export function DeleteAccount() {
  const [state, action, pending] = useActionState(closeAccount, {})
  return (
    <details>
      <summary>Delete account<span className="disclosure-icon" aria-hidden="true" /></summary>
      <form className="stack" action={action} aria-label="Delete account">
        <p className="error">Deleting your account clears your profile and signs you out on all devices. You’ll lose access to subscriptions and past orders. Transaction records are retained as required. This action is permanent.</p>
        <p>Confirm with your current password. If you use Google or Apple and have no password, sign out and reset your password using your sign-in email first.</p>
        <Password />
        <div className={styles.consent}>
          <input type="checkbox" name="confirm" id="confirm" required />
          <label htmlFor="confirm">I confirm permanent deletion of this account</label>
        </div>
        <Feedback state={state} />
        <ConfirmSubmit
          title="Permanently delete account?"
          description="Your profile will be cleared and you’ll be signed out on all devices. You’ll lose access to subscriptions and past orders. This action is permanent."
          confirmLabel="Delete permanently"
          disabled={pending}
          className="btn danger" danger
        >
          {pending ? 'Deleting…' : 'Confirm account deletion'}
        </ConfirmSubmit>
      </form>
    </details>
  )
}

export function ProfileForm({ initial }: { initial: ProfileFields }) {
  const [state, action, pending] = useActionState(saveProfile, {})
  const [values, setValues] = useState(initial)
  function field(name: keyof ProfileFields) {
    return {
      name, id: name, value: values[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setValues({ ...values, [name]: event.target.value }),
    }
  }
  return (
    <form action={action} aria-labelledby="profile-heading" className={cn('panel stack', styles.profileForm)}>
      <div className="field">
        <label htmlFor="displayName">Display name</label>
        <input {...field('displayName')} autoComplete="nickname" maxLength={80} required />
      </div>
      <div className="field">
        <label htmlFor="username">Username{!initial.username && ' (optional)'}</label>
        <input {...field('username')} autoComplete="off" autoCorrect="off" autoCapitalize="none"
          spellCheck={false} minLength={2} maxLength={30} required={Boolean(initial.username)}
          pattern="[A-Za-z0-9_]{2,30}" aria-describedby="username-hint" />
        <small id="username-hint" className="muted">Use 2–30 letters, digits or underscores, including at least one non-digit.</small>
      </div>
      <div className="field">
        <label htmlFor="bio">Bio (optional)</label>
        <textarea {...field('bio')} rows={5} maxLength={500} aria-describedby="bio-hint" />
        <small className="muted" id="bio-hint">Up to 500 characters. Leave out private information such as your phone number.</small>
      </div>
      <Feedback state={state} />
      <div className="row">
        <button type="submit" className="btn primary" disabled={pending}>{pending ? 'Saving…' : 'Save profile'}</button>
      </div>
    </form>
  )
}
