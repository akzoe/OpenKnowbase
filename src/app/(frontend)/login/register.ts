'use server'

import type { AuthState } from '@/lib/auth-actions'
import { emailFlow } from '@/lib/email-flow'

export async function registerReader(_: AuthState, form: FormData): Promise<AuthState> {
  return emailFlow('register', form)
}
