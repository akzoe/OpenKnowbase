'use server'

import { redirect } from 'next/navigation'
import { requireUser, viewer } from '@/lib/auth'
import { normalizePhone, safeReturnTo } from '@/lib/identity'
import { consentRequired, deleteReader, setSession, signIn, signOut, updateProfile } from '@/lib/identity-operations'
import { provenOrders } from '@/lib/order-proof'
import { requestSandboxCode, resetSandboxPassword, sandboxRecoveryEnabled } from '@/lib/sandbox-recovery'

export type AuthState = { error?: string; saved?: boolean; previewCode?: string }

export type LookupState = { error?: string; orders?: Awaited<ReturnType<typeof provenOrders>> }

export async function lookupOrders(_: LookupState, form: FormData): Promise<LookupState> {
  if (await viewer()) redirect('/account/orders')
  if (form.get('consent') !== 'on') return { error: consentRequired }
  const phone = normalizePhone(form.get('phone'))
  if (!phone) return { error: '请输入 11 位中国大陆手机号。' }
  try {
    const orders = await provenOrders(phone)
    return { orders: orders.map(({ reference, title, termDays, amount, status, createdAt }) => ({
      reference, title, termDays, amount, status, createdAt,
    })) }
  } catch {
    return { error: '暂时无法查询，请稍后再试或登录查看订单。' }
  }
}

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const result = await signIn({
    consent: form.get('consent') === 'on', phone: form.get('phone'), password: form.get('password'),
  })
  if ('error' in result) return { error: result.error }
  redirect(safeReturnTo(form.get('returnTo')))
}

export async function logout(): Promise<void> {
  await signOut()
  redirect('/')
}

export async function saveProfile(_: AuthState, form: FormData): Promise<AuthState> {
  const user = await requireUser('/account/profile')
  const result = await updateProfile(user, {
    username: form.get('username'), displayName: form.get('displayName'), bio: form.get('bio'),
  })
  return 'error' in result ? { error: result.error } : { saved: true }
}

export async function closeAccount(_: AuthState, form: FormData): Promise<AuthState> {
  const user = await requireUser('/account/profile')
  const result = await deleteReader(user, {
    confirm: form.get('confirm') === 'on', password: form.get('password'),
  })
  if ('error' in result) return { error: result.error }
  redirect('/')
}

export async function recover(_: AuthState, form: FormData): Promise<AuthState> {
  if (!sandboxRecoveryEnabled()) return { error: '短信验证暂不可用。' }
  if (form.get('restart') === 'yes') return {}
  if (form.get('step') === 'request') {
    if (form.get('consent') !== 'on') return { error: consentRequired }
    const phone = normalizePhone(form.get('phone'))
    if (!phone) return { error: '请输入 11 位中国大陆手机号。' }
    try {
      return { previewCode: await requestSandboxCode(phone) }
    } catch {
      return { error: '无法获取验证码，请确认使用的是预览专用手机号。' }
    }
  }
  const code = form.get('code')
  const password = form.get('password')
  if (typeof code !== 'string' || !/^\d{6}$/.test(code) || typeof password !== 'string' ||
      password.length < 8 || password.length > 128) {
    return { error: '需要 6 位验证码和 8 至 128 位新密码，请重新获取验证码。' }
  }
  try {
    await setSession(await resetSandboxPassword(code, password))
  } catch {
    return { error: '验证失败或验证码已过期，请重新获取验证码。' }
  }
  redirect(safeReturnTo(form.get('returnTo'), '/account/orders'))
}
