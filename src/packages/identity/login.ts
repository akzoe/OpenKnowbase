import 'server-only'
import { cookies } from 'next/headers'
import { authenticate, type Input, type Result } from './lib/authenticate'
import { cms } from '@/packages/storage/server'
import { normalizeEmail, normalizePhone, hasPhoneAddress } from '@/packages/identity/addresses'
import type { User } from '@/payload-types'

export const consentRequired = 'Read and accept the Terms of Service and Privacy Policy first.'

export async function setSession(token: string) {
  const payload = await cms()
  const auth = payload.collections.users.config.auth
  const store = await cookies()
  store.set(`${payload.config.cookiePrefix}-token`, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: auth.cookies.secure,
    maxAge: auth.tokenExpiration,
  })
}

export async function signInVerifiedUser(id: number): Promise<boolean> {
  if (!Number.isSafeInteger(id) || id < 1) return false
  try {
    const payload = await cms()
    const collectionConfig = payload.collections.users.config
    if (!collectionConfig.auth.useSessions) return false
    const user = await payload.findByID({
      collection: 'users', id, depth: 0, showHiddenFields: true,
      select: {
        role: true, disabled: true, email: true, sessions: true, lockUntil: true,
        creatorRequested: true, createdAt: true, updatedAt: true,
      },
    })
    if (!user || user.id !== id || user.disabled || !['reader', 'creator'].includes(user.role) ||
        !normalizeEmail(user.email) ||
        (user.lockUntil && Date.parse(user.lockUntil) > Date.now())) return false

    const { createLocalReq, getFieldsToSign, jwtSign } = await import('payload')
    const { addSessionToUser } = await import('payload/shared')
    const req = await createLocalReq({}, payload)
    const account = { ...user, collection: 'users' as const }
    for (const hook of collectionConfig.hooks.beforeLogin ?? []) {
      await hook({ collection: collectionConfig, context: req.context, req, user: account })
    }
    // Payload writes the supplied object back. Never restore stale profile or credential fields.
    const { sid } = await addSessionToUser({
      collectionConfig, payload, req, user: { id, sessions: user.sessions } as User,
    })
    if (!sid) return false
    const current = await payload.findByID({
      collection: 'users', id, depth: 0, showHiddenFields: true,
      select: { role: true, disabled: true, email: true, sessions: true },
    })
    if (current.disabled || current.role !== user.role || current.email !== user.email ||
        !current.sessions?.some(session => session.id === sid)) return false
    const { token } = await jwtSign({
      fieldsToSign: getFieldsToSign({ collectionConfig, email: user.email, sid, user: account }),
      secret: payload.secret,
      tokenExpiration: collectionConfig.auth.tokenExpiration,
    })
    await setSession(token)
    return true
  } catch {
    return false
  }
}

async function legacyEmail(phone: string) {
  const payload = await cms()
  const { docs } = await payload.find({
    collection: 'users', depth: 0, limit: 1, where: { phone: { equals: phone } },
    select: { email: true, phone: true },
  })
  const user = docs[0]
  if (user?.phone !== phone) return null
  return hasPhoneAddress(user) ? user.email : normalizeEmail(user.email)
}

export async function signIn(input: Input, expectedId?: number): Promise<Result> {
  if (input.consent !== true) return { error: consentRequired, status: 400 }
  const phone = normalizePhone(input.phone)
  const email = normalizeEmail(input.email)
  if ((input.email != null && input.phone != null) || (!phone && !email)) {
    return { error: 'Enter a valid email or existing phone number.', status: 400 }
  }
  const address = phone ? await legacyEmail(phone) : email
  const result = address && await authenticate(address, input.password)
  if (!result || (phone && result.user.phone !== phone) ||
      (expectedId !== undefined && (result.user.id !== expectedId || result.user.role === 'admin'))) {
    return { error: 'Sign-in failed. Check your account details and password and try again.', status: 401 }
  }
  await setSession(result.token)
  return { user: result.user }
}
