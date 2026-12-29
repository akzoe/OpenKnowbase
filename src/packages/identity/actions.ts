'use server'

import { redirect } from 'next/navigation'
import { requireUser, viewer } from '@/packages/identity/session'
import { emailFlow, type AuthState } from '@/packages/verification/email'
import { normalizePhone, safeReturnTo } from '@/packages/identity/addresses'
import { consentRequired, signIn } from './login'
import { deleteReader, signOut, updateProfile } from './lib/account'
import { guestReceipts } from '@/packages/guest-orders/lookup'

export type { AuthState } from '@/packages/verification/email'
type LookupState = { error?: string; orders?: Awaited<ReturnType<typeof guestReceipts>> }

export async function lookupOrders(_: LookupState, form: FormData): Promise<LookupState> {
  if (await viewer()) redirect('/account/orders')
  if (form.get('consent') !== 'on') return { error: consentRequired }
  const phone = normalizePhone(form.get('phone'))
  if (!phone) return { error: 'Enter an 11-digit mainland China phone number.' }
  try {
    return { orders: await guestReceipts(phone) }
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
