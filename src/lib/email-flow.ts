import 'server-only'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { viewer } from '@/lib/auth'
import type { AuthState } from '@/lib/auth-actions'
import { cms, database } from '@/lib/cms'
import { emailMode, type EmailPurpose } from '@/lib/email-provider'
import { recoverableUser, requestEmailCode, unavailable, verifyEmailCode } from '@/lib/email-verification'
import { normalizeEmail, normalizePhone, phoneEmail, safeReturnTo } from '@/lib/identity'
import { consentRequired, setSession, signIn } from '@/lib/identity-operations'
import { requestSandboxCode, resetSandboxPassword, sandboxPhone } from '@/lib/sandbox-recovery'
import { siteOrigin } from '@/lib/site-origin'
import { reportTransactionFailure } from '@/lib/transaction-log'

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

export async function emailFlow(purpose: EmailPurpose, form: FormData): Promise<AuthState> {
  const result = await emailResult(purpose, form)
  if ('redirectTo' in result) redirect(result.redirectTo)
  return result
}

export async function emailResult(purpose: EmailPurpose, form: FormData): Promise<AuthState | { redirectTo: string }> {
  const register = purpose === 'register'
  const binding = purpose === 'bind'
  const returnTo = safeReturnTo(form.get('returnTo'), register ? '/account/library' : '/account/orders')
  const user = await viewer()
  if (user && !binding) return { redirectTo: returnTo }
  if (form.get('restart') === 'yes') return {}
  const mode = emailMode()
  if (mode === 'disabled' || (await headers()).get('origin') !== siteOrigin()) return { error: unavailable }
  if (form.get('consent') !== 'on') return { error: consentRequired }
  if (register && form.get('legalVersion') !== legalVersion) {
    return { error: 'The agreement has changed. Refresh, review it and confirm again.' }
  }
  const phone = normalizePhone(user?.phone)
  const failedBinding = { error: 'Couldn’t link this email. Use an unregistered address or try again later.' }
  if (binding && (!user || user.disabled || user.role === 'admin' || !phone || user.email !== phoneEmail(phone))) {
    return failedBinding
  }
  const probe = purpose === 'recover' && mode === 'sandbox' && !form.has('email') &&
    normalizePhone(form.get('phone')) === sandboxPhone
  const email = normalizeEmail(form.get('email'))
  if (!probe && !email) return { error: 'Enter a valid email address.' }
  const step = form.get('step')
  if (step === 'request') {
    try {
      if (email) return await requestEmailCode(purpose, email, user?.id)
      return { challenge: 'probe', previewCode: await requestSandboxCode(sandboxPhone) }
    } catch {
      return { error: unavailable }
    }
  }

  const challenge = String(form.get('challenge') ?? '')
  const code = String(form.get('code') ?? '')
  const validId = probe ? challenge === 'probe' : /^[a-f0-9-]{36}$/.test(challenge)
  if (step !== 'verify' || !validId || !/^\d{6}$/.test(code)) {
    return { error: 'Request a code and enter the 6 digits first.' }
  }
  const password = binding ? '' : form.get('password')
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
