import type { User } from '@/payload-types'

export function hasRole(user: Pick<User, 'role' | 'disabled'>, role: User['role']) {
  return !user.disabled && user.role === role
}
