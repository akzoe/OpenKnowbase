import { myTerms } from '@/packages/earnings/statement'
import { viewer } from '@/packages/identity/session'
import { legalVersion } from '@/packages/legal/version'
import type { User } from '@/payload-types'

export async function invitation(user: Pick<User, 'creatorRequested'>) {
  return { terms: await myTerms(), requested: user.creatorRequested, legalVersion }
}

export async function onboarding() {
  const user = await viewer()
  if (!user || user.role !== 'reader') return { user, terms: null, requested: false }
  return { user, ...await invitation(user) }
}
