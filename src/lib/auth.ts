import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { cms } from '@/lib/cms'
import { safeReturnTo } from '@/lib/identity'
import type { User } from '@/payload-types'

// Payload validates the JWT and session and reads the current user from the database.
export const viewer = cache(async (): Promise<User | null> => {
  const requestHeaders = await headers()
  if (!requestHeaders.has('cookie') && !requestHeaders.has('authorization')) return null
  const payload = await cms()
  const { user } = await payload.auth({ headers: requestHeaders })
  return user?.collection === 'users' && !user.disabled ? user : null
})

export async function requireUser(returnTo?: string): Promise<User> {
  const user = await viewer()
  if (!user) redirect(`/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`)
  return user
}

export async function requireRole(
  role: 'creator' | 'admin',
  returnTo = role === 'admin' ? '/admin/orders' : '/creator-dashboard',
): Promise<User> {
  const user = await requireUser(returnTo)
  if (user.role !== role) {
    redirect(role === 'creator' && user.role === 'reader' ? '/creator-onboarding' : '/account/library')
  }
  return user
}
