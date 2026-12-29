import 'server-only'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { legalVersion } from '@/packages/legal/version'
import { viewer } from '@/packages/identity/session'
import { cms, database } from '@/packages/storage/server'
import { emailMode } from './channels'
import type { EmailPurpose } from './lib/delivery'
import { recoverableUser, requestEmailCode, unavailable, verifyEmailCode } from '@/packages/verification/lib/codes'
import { hasPhoneAddress, normalizeEmail, normalizePhone, phoneEmail, safeReturnTo } from '@/packages/identity/addresses'
import { consentRequired, setSession, signIn } from '@/packages/identity/login'
import { requestSandboxCode, resetSandboxPassword, sandboxPhone } from '@/packages/verification/sandbox'
import { siteOrigin } from '@/packages/http/origin'
import { reportTransactionFailure } from '@/packages/telemetry/events'

export type AuthState = { error?: string; saved?: boolean; challenge?: string; previewCode?: string }
export { unavailable }

async function markSandboxUser(id: number) {
  if (emailMode() !== 'sandbox') return
  const db = await database()
  await db.prepare('INSERT OR IGNORE INTO email_sandbox_users(user_id) VALUES (?)').bind(id).run()
}

async function createReader(email: string, password: string) {
  const payload = await cms()
  const reader = await payload.create({
    collection: 'users',
    data: { email, password, role: 'reader', disabled: true, creatorRequested: false },
  })
  const db = await database()
  const [, activated] = await db.batch([
    db.prepare(`INSERT INTO audit_events(actor_id, action, target, reason)
      VALUES (?, 'account.register.email', ?, ?)`).bind(reader.id, `user:${reader.id}`, legalVersion),
    db.prepare(`UPDATE users SET disabled = 0 WHERE id = ? AND email = ? AND role = 'reader' AND disabled = 1
      AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id = users.id AND action = 'account.register.email'
        AND reason = ?)`).bind(reader.id, email, legalVersion),
  ])
  if (!activated.meta.changes) throw new Error('Couldn’t activate this reader account.')
  await markSandboxUser(reader.id)
  return reader.id
}

async function resetPassword(id: number, email: string, password: string) {
  if (await recoverableUser(email) !== id) return false
  const payload = await cms()
  const saved = await payload.update({
    collection: 'users', id,
    data: {
      password, sessions: [], loginAttempts: 0, lockUntil: null,
      resetPasswordToken: null, resetPasswordExpiration: null, resetPasswordRequestedAt: null,
    },
  })
  return saved.id === id && !saved.disabled && saved.role !== 'admin' && saved.email === email
}

async function bindLegacyEmail(id: number, phone: string, email: string) {
  const db = await database()
  const bound = await db.prepare(`UPDATE users SET email = ?, updated_at = ?
    WHERE id = ? AND phone = ? AND email = ? AND disabled = 0 AND role IN ('reader', 'creator') RETURNING id`)
    .bind(email, new Date().toISOString(), id, phone, phoneEmail(phone)).first()
  if (!bound) return false
  await markSandboxUser(id)
  return true
}

type EmailCommand = {
  step?: string; challenge?: string; code?: string; email?: string; password?: string
  phone?: string; legalVersion?: string; returnTo?: string; restart?: string; consent: boolean
}

export async function emailFlow(purpose: EmailPurpose, form: FormData): Promise<AuthState> {
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : undefined
  }
  const result = await emailResult(purpose, {
    step: field('step'), challenge: field('challenge'), code: field('code'),
    email: form.has('email') ? field('email') ?? '' : undefined, password: field('password'),
    phone: field('phone'), legalVersion: field('legalVersion'), returnTo: field('returnTo'),
    restart: field('restart'), consent: form.get('consent') === 'on',
  })
  if ('redirectTo' in result) redirect(result.redirectTo)
  return result
}

export async function emailResult(purpose: EmailPurpose, input: EmailCommand): Promise<AuthState | { redirectTo: string }> {
  const register = purpose === 'register'
  const binding = purpose === 'bind'
  const returnTo = safeReturnTo(input.returnTo, register ? '/account/library' : '/account/orders')
  const user = await viewer()
  if (user && !binding) return { redirectTo: returnTo }
  if (input.restart === 'yes') return {}
  const mode = emailMode()
  if (mode === 'disabled' || (await headers()).get('origin') !== siteOrigin()) return { error: unavailable }
  if (!input.consent) return { error: consentRequired }
  if (register && input.legalVersion !== legalVersion) {
    return { error: 'The agreement has changed. Refresh, review it and confirm again.' }
  }
  const phone = normalizePhone(user?.phone)
  const failedBinding = { error: 'Couldn’t link this email. Use an unregistered address or try again later.' }
  if (binding && (!user || user.disabled || user.role === 'admin' || !phone || !hasPhoneAddress(user))) {
    return failedBinding
  }
  const probe = purpose === 'recover' && mode === 'sandbox' && input.email === undefined &&
    normalizePhone(input.phone) === sandboxPhone
  const email = normalizeEmail(input.email)
  if (!probe && !email) return { error: 'Enter a valid email address.' }
  const step = input.step
  if (step === 'request') {
    try {
      if (email) return await requestEmailCode(purpose, email, user?.id)
      return { challenge: 'probe', previewCode: await requestSandboxCode(sandboxPhone) }
    } catch {
      return { error: unavailable }
    }
  }

  const challenge = String(input.challenge ?? '')
  const code = String(input.code ?? '')
  const validId = probe ? challenge === 'probe' : /^[a-f0-9-]{36}$/.test(challenge)
  if (step !== 'verify' || !validId || !/^\d{6}$/.test(code)) {
    return { error: 'Request a code and enter the 6 digits first.' }
  }
  const password = binding ? '' : input.password
  if (typeof password !== 'string' || (!binding && (password.length < 8 || password.length > 128 || !password.trim()))) {
    return { error: 'Use 8–128 characters with at least one non-space character.', challenge }
  }
  if (!email) {
    try {
      await setSession(await resetSandboxPassword(code, password))
    } catch {
      return { error: 'Verification failed or the code expired. Request another code.' }
    }
    return { redirectTo: returnTo }
  }

  let id: number | null
  try {
    const verified = await verifyEmailCode(purpose, email, challenge, code)
    if ('error' in verified) return verified
    id = verified.userId
  } catch {
    return { error: unavailable }
  }
  if (binding) {
    if (!user || user.id !== id || !phone || !await bindLegacyEmail(id, phone, email).catch(() => false)) {
      return failedBinding
    }
    revalidatePath('/account/profile')
    return { redirectTo: '/account/profile' }
  }
  if (register) {
    try {
      id = await createReader(email, password)
    } catch {
      reportTransactionFailure('register')
      return { error: 'Couldn’t register. Try signing in, resetting your password or trying again later.' }
    }
  } else if (!id || !await resetPassword(id, email, password).catch(() => false)) {
    return { error: 'Couldn’t set your password. Check that you used the original account email.' }
  }
  const result = await signIn({ email, password, consent: true }, id).catch(() => null)
  if (!result || 'error' in result) {
    reportTransactionFailure('sign_in')
    return { error: `${register ? 'Registration complete' : 'Password updated'}. Sign in with your new password.` }
  }
  return { redirectTo: returnTo }
}
