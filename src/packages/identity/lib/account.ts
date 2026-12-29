import 'server-only'
import { logout as payloadLogout } from '@payloadcms/next/auth'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { removeAvatar } from '@/packages/avatars/server'
import { cms } from '@/packages/storage/server'
import type { User } from '@/payload-types'
import { hasPhoneAddress, isUsernameAvailableFormat, normalizeEmail } from '../addresses'
import { authenticate, type Input, type Result } from './authenticate'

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
  const legacy = hasPhoneAddress(user)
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
