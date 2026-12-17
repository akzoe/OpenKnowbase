'use server'

import { redirect } from 'next/navigation'
import { requireUser, viewer } from '@/lib/auth'
import { emailFlow } from '@/lib/email-flow'
import { normalizePhone, safeReturnTo } from '@/lib/identity'
import { consentRequired, deleteReader, signIn, signOut, updateProfile } from '@/lib/identity-operations'
import { provenOrders } from '@/lib/order-proof'

export type AuthState = { error?: string; saved?: boolean; challenge?: string; previewCode?: string }

export type LookupState = { error?: string; orders?: Awaited<ReturnType<typeof provenOrders>> }

export async function lookupOrders(_: LookupState, form: FormData): Promise<LookupState> {
  if (await viewer()) redirect('/account/orders')
  if (form.get('consent') !== 'on') return { error: consentRequired }
  const phone = normalizePhone(form.get('phone'))
  if (!phone) return { error: 'Enter an 11-digit mainland China phone number.' }
  try {
    const orders = await provenOrders(phone)
    return { orders: orders.map(({ reference, title, termDays, amount, status, createdAt }) => ({
      reference, title, termDays, amount, status, createdAt,
    })) }
  } catch {
    return { error: 'Couldn’t look up orders. Try again later or sign in.' }
  }
}

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const result = await signIn({
    consent: form.get('consent') === 'on', email: form.get('email'),
    phone: form.get('phone'), password: form.get('password'),
  }).catch(() => null)
  if (!result) return { error: 'Account service unavailable. Try again later.' }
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
  return emailFlow('recover', form)
}

export async function bindEmail(_: AuthState, form: FormData): Promise<AuthState> {
  return emailFlow('bind', form)
}
