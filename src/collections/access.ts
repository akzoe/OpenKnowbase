import type { PayloadRequest } from 'payload'

export function isAdmin({ req }: { req: PayloadRequest }) {
  return req.user?.role === 'admin' && !req.user.disabled
}

// Business mutations must go through the server actions, including for administrators.
export const privateAccess = {
  read: isAdmin,
  create: () => false,
  update: () => false,
  delete: () => false,
}
