import 'server-only'
import { logout as payloadLogout } from '@payloadcms/next/auth'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { removeAvatar } from '@/lib/avatar'
import { cms } from '@/lib/cms'
import { isUsernameAvailableFormat, normalizePhone, phoneEmail } from '@/lib/identity'
import type { User } from '@/payload-types'

type Input = Record<string, unknown>
type Result = { error: string; status: number } | { user: User }
export const consentRequired = '请先阅读并同意服务条款和隐私政策。'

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

async function authenticate(phone: string, password: unknown) {
  if (typeof password !== 'string' || !password || password.length > 512) return null
  const payload = await cms()
  const result = await payload.login({
    collection: 'users',
    data: { email: phoneEmail(phone), password },
    depth: 0,
  }).catch(() => null)
  if (!result?.token || !result.user || result.user.disabled || result.user.phone !== phone) return null
  return { user: result.user, token: result.token }
}

export async function signIn(input: Input): Promise<Result> {
  if (input.consent !== true) return { error: consentRequired, status: 400 }
  const phone = normalizePhone(input.phone)
  if (!phone) return { error: '请输入 11 位中国大陆手机号。', status: 400 }
  const result = await authenticate(phone, input.password)
  if (!result) return { error: '登录失败，请检查手机号和密码后重试。', status: 401 }
  await setSession(result.token)
  return { user: result.user }
}

export async function updateProfile(user: User, input: Input): Promise<Result> {
  const keys = Object.keys(input)
  if (!keys.length || keys.some((field) => !['username', 'displayName', 'bio'].includes(field))) {
    return { error: '请检查需要修改的资料。', status: 400 }
  }
  const data: Partial<Pick<User, 'displayName' | 'username' | 'bio'>> = {}
  if ('username' in input) {
    const username = typeof input.username === 'string' ? input.username.trim() : null
    if (username === null || ((username || user.username) && !isUsernameAvailableFormat(username))) {
      return { error: '用户名不可用。请使用 2 至 30 个字母、数字或下划线，不能全为数字。', status: 400 }
    }
    data.username = username || null
  }
  if ('displayName' in input) {
    const name = typeof input.displayName === 'string' ? input.displayName.trim() : ''
    if (!name || name.length > 80) return { error: '请输入显示名称，最多 80 个字符。', status: 400 }
    data.displayName = name
  }
  if ('bio' in input) {
    if (typeof input.bio !== 'string' || input.bio.trim().length > 500) {
      return { error: '个人简介最多 500 个字符。', status: 400 }
    }
    data.bio = input.bio.trim()
  }
  const payload = await cms()
  const saved = await payload.update({ collection: 'users', id: user.id, data }).catch(() => null)
  if (!saved) return { error: '资料未保存，请检查用户名是否已被使用，或稍后重试。', status: 409 }
  revalidatePath('/account/profile')
  if (user.role === 'creator') {
    if (user.username) revalidatePath(`/creator-profile/${user.username}`)
    if (saved.username && saved.username !== user.username) revalidatePath(`/creator-profile/${saved.username}`)
  }
  return { user: saved }
}

export async function deleteReader(user: User, input: Input): Promise<Result> {
  if (user.role !== 'reader' || user.disabled || !user.phone) {
    return { error: '当前账户不可自助注销。', status: 403 }
  }
  if (input.confirm !== true) return { error: '请确认永久注销账户。', status: 400 }
  const verified = await authenticate(user.phone, input.password)
  if (!verified || verified.user.id !== user.id || verified.user.role !== 'reader') {
    return { error: '账户验证失败，请检查当前密码。', status: 401 }
  }
  // Fail before removing access if private object cleanup needs to be retried.
  try {
    await removeAvatar(user.id)
  } catch {
    return { error: '暂时无法清除头像，注销未完成，请稍后再试。', status: 503 }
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
      sessions: [], resetPasswordToken: null, resetPasswordExpiration: null,
    },
  }).catch(() => null)
  if (!closed?.disabled) return { error: '注销未完成，请稍后再试。', status: 503 }
  const store = await cookies()
  store.delete(`${payload.config.cookiePrefix}-token`)
  return { user: closed }
}
