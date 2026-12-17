import 'server-only'
import { logout as payloadLogout } from '@payloadcms/next/auth'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { removeAvatar } from '@/lib/avatar'
import { cms } from '@/lib/cms'
import { isUsernameAvailableFormat, normalizeEmail, normalizePhone, phoneEmail } from '@/lib/identity'
import type { User } from '@/payload-types'

type Input = Record<string, unknown>
type Result = { error: string; status: number } | { user: User }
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

export async function signOut() {
  const payload = await cms()
  try {
    await payloadLogout({ config: payload.config })
  } finally {
    // Also remove an expired or otherwise invalid cookie.
    const store = await cookies()
    store.delete(`${payload.config.cookiePrefix}-token`)
  }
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

async function authenticate(email: string, password: unknown) {
  if (typeof password !== 'string' || !password || password.length > 512) return null
  const payload = await cms()
  const result = await payload.login({
    collection: 'users', data: { email, password }, depth: 0,
  }).catch(() => null)
  if (!result?.token || !result.user || result.user.disabled || result.user.email !== email) return null
  return { user: result.user, token: result.token }
}

async function legacyEmail(phone: string) {
  const payload = await cms()
  const { docs } = await payload.find({
    collection: 'users', depth: 0, limit: 1, where: { phone: { equals: phone } },
    select: { email: true, phone: true },
  })
  const user = docs[0]
  if (user?.phone !== phone) return null
  return user.email === phoneEmail(phone) ? user.email : normalizeEmail(user.email)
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

export async function updateProfile(user: User, input: Input): Promise<Result> {
  const keys = Object.keys(input)
  if (!keys.length || keys.some((field) => !['username', 'displayName', 'bio'].includes(field))) {
    return { error: 'Check your profile changes.', status: 400 }
  }
  const data: Partial<Pick<User, 'displayName' | 'username' | 'bio'>> = {}
  if ('username' in input) {
    const username = typeof input.username === 'string' ? input.username.trim() : null
    if (username === null || ((username || user.username) && !isUsernameAvailableFormat(username))) {
      return { error: 'Use 2–30 letters, digits or underscores, including at least one non-digit.', status: 400 }
    }
    data.username = username || null
  }
  if ('displayName' in input) {
    const name = typeof input.displayName === 'string' ? input.displayName.trim() : ''
    if (!name || name.length > 80) return { error: 'Enter a display name of up to 80 characters.', status: 400 }
    data.displayName = name
  }
  if ('bio' in input) {
    if (typeof input.bio !== 'string' || input.bio.trim().length > 500) {
      return { error: 'Your bio can have up to 500 characters.', status: 400 }
    }
    data.bio = input.bio.trim()
  }
  const payload = await cms()
  const saved = await payload.update({ collection: 'users', id: user.id, data }).catch(() => null)
  if (!saved) return { error: 'Profile not saved. Check whether the username is taken or try again later.', status: 409 }
  revalidatePath('/account/profile')
  if (user.role === 'creator') {
    if (user.username) revalidatePath(`/creator-profile/${user.username}`)
    if (saved.username && saved.username !== user.username) revalidatePath(`/creator-profile/${saved.username}`)
  }
  return { user: saved }
}

export async function deleteReader(user: User, input: Input): Promise<Result> {
  const legacy = user.phone && normalizePhone(user.phone) === user.phone && user.email === phoneEmail(user.phone)
  if (user.role !== 'reader' || user.disabled || (!legacy && !normalizeEmail(user.email))) {
    return { error: 'This account can’t be deleted through self-service.', status: 403 }
  }
  if (input.confirm !== true) return { error: 'Confirm permanent account deletion.', status: 400 }
  const verified = await authenticate(user.email, input.password)
  if (!verified || verified.user.id !== user.id || verified.user.role !== 'reader') {
    return { error: 'Verification failed. Check your current password.', status: 401 }
  }
  // Fail before removing access if private object cleanup needs to be retried.
  try {
    await removeAvatar(user.id)
  } catch {
    return { error: 'Couldn’t remove your photo. Account deletion incomplete. Try again later.', status: 503 }
  }
  const payload = await cms()
  // Keep the numeric ID and transaction history. Remove personal data, credentials
  // and every session, including the temporary one issued during reauthentication.
  const closed = await payload.update({
    collection: 'users', id: user.id,
    data: {
      disabled: true, creatorRequested: false,
      phone: null, username: null, displayName: null, bio: null,
      email: `deleted-${crypto.randomUUID()}@deleted.openknowbase.invalid`,
      password: crypto.randomUUID() + crypto.randomUUID(),
      sessions: [], resetPasswordToken: null, resetPasswordExpiration: null, resetPasswordRequestedAt: null,
    },
  }).catch(() => null)
  if (!closed?.disabled) return { error: 'Account deletion incomplete. Try again later.', status: 503 }
  const store = await cookies()
  store.delete(`${payload.config.cookiePrefix}-token`)
  return { user: closed }
}
