import type { CollectionConfig, PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'

import {
  AuditEvents,
  Grants,
  KnowledgeBases,
  Notes,
  Orders,
  ProductVersions,
  ReadingHistory,
} from '@/collections/Domain'
import { Media } from '@/collections/Media'
import { Users } from '@/collections/Users'

const collections: CollectionConfig[] = [
  Users,
  Media,
  KnowledgeBases,
  ProductVersions,
  Notes,
  Orders,
  Grants,
  ReadingHistory,
  AuditEvents,
]

describe.each([
  { actor: 'guest', user: null, canRead: false },
  { actor: 'disabled admin', user: { role: 'admin', disabled: true }, canRead: false },
  { actor: 'admin', user: { role: 'admin', disabled: false }, canRead: true },
])('Payload API as $actor', ({ user, canRead }) => {
  const req = { user } as PayloadRequest

  it('controls access to the CMS dashboard', async () => {
    expect(await Users.access?.admin?.({ req })).toBe(canRead)
  })

  it('checks collection reads and blocks direct mutations', async () => {
    for (const { slug, access } of collections) {
      expect(await access?.read?.({ req }), slug).toBe(canRead)
      for (const action of ['create', 'update', 'delete'] as const) {
        expect(await access?.[action]?.({ req }), `${slug}:${action}`).toBe(false)
      }
    }
  })
})
