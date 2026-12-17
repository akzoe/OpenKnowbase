'use server'

import type { AuthState } from '@/packages/identity/actions'
import { emailFlow } from '@/packages/verification/email'

export async function registerReader(_: AuthState, form: FormData): Promise<AuthState> {
  return emailFlow('register', form)
}
