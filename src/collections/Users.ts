import { Forbidden, type CollectionConfig } from 'payload'
import { isAdmin, privateAccess } from './access'

export const Users: CollectionConfig = {
  slug: 'users',
  typescript: { interface: 'User' },
  access: { ...privateAccess, admin: isAdmin, unlock: () => false },
  admin: {
    useAsTitle: 'email',
  },
  auth: {
    cookies: { secure: process.env.NODE_ENV === 'production' && process.env.OKB_LOCAL !== '1' },
    useSessions: true,
  },
  hooks: {
    beforeOperation: [
      ({ operation, req }) => {
        if (operation === 'refresh' && !isAdmin({ req })) throw new Forbidden(req.t)
        // Payload's first-register endpoint bypasses access.create. Only the Local API
        // may provision users, including the initial administrator from the seed script.
        if (
          req.payloadAPI !== 'local' &&
          ['create', 'forgotPassword', 'resetPassword'].includes(operation)
        ) {
          throw new Forbidden(req.t)
        }
      },
    ],
    beforeLogin: [
      ({ req, user }) => {
        if (user.disabled || (req.payloadAPI !== 'local' && user.role !== 'admin')) {
          throw new Forbidden(req.t)
        }
      },
    ],
  },
  fields: [
    {
      name: 'role',
      type: 'select',
      options: ['reader', 'creator', 'admin'],
      required: true,
      defaultValue: 'reader',
    },
    {
      name: 'phone',
      type: 'text',
      unique: true,
      validate: (value: string | null | undefined) =>
        !value || /^\+861[3-9]\d{9}$/.test(value) || '请使用带 +86 区号的手机号码',
    },
    { name: 'username', type: 'text', unique: true },
    { name: 'displayName', type: 'text' },
    { name: 'bio', type: 'textarea' },
    { name: 'disabled', type: 'checkbox', required: true, defaultValue: false },
    { name: 'creatorRequested', type: 'checkbox', required: true, defaultValue: false },
  ],
}
