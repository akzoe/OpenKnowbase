import 'server-only'
import { legalVersion } from '@/packages/legal/version'
import { cms, database } from '@/packages/storage/server'
import { normalizeEmail } from '@/packages/identity/addresses'
import { signInVerifiedUser } from '@/packages/identity/login'
import { randomToken, type Provider } from '@/packages/social/provider'

type Identity = { email: string; subjectHash: string }

export async function linkedProviders(user: number) {
  const db = await database()
  const rows = await db.prepare('SELECT provider FROM social_identities WHERE user_id = ?')
    .bind(user).all<{ provider: Provider }>()
  return rows.results.map(row => row.provider)
}

function bind(db: D1Database, provider: Provider, identity: Identity, user: number) {
  return db.prepare(`INSERT INTO social_identities(provider, subject_hash, user_id)
    SELECT ?, ?, id FROM users WHERE id = ? AND email = ? COLLATE NOCASE
    AND disabled = 0 AND role IN ('reader', 'creator')
    ON CONFLICT DO NOTHING RETURNING user_id`)
    .bind(provider, identity.subjectHash, user, identity.email)
}

export async function acceptIdentity(provider: Provider, identity: Identity, linkUser: number | null) {
  const db = await database()
  if (linkUser !== null) {
    return await bind(db, provider, identity, linkUser).first() ? 'linked' : 'conflict'
  }
  const known = await db.prepare(`SELECT s.user_id, u.role, u.email, u.disabled FROM social_identities s
    LEFT JOIN users u ON u.id = s.user_id WHERE s.provider = ? AND s.subject_hash = ?`)
    .bind(provider, identity.subjectHash)
    .first<{ user_id: number; role: string; email: string; disabled: number }>()
  if (known) {
    if (known.disabled || !['reader', 'creator'].includes(known.role) || !normalizeEmail(known.email)) return 'blocked'
    return await signInVerifiedUser(known.user_id) ? 'signedIn' : 'blocked'
  }
  const existing = await db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE')
    .bind(identity.email).first()
  if (existing) return 'existing'

  const payload = await cms()
  const reader = await payload.create({
    collection: 'users', depth: 0,
    data: {
      email: identity.email, password: randomToken(), role: 'reader', disabled: true, creatorRequested: false,
    },
  })
  const action = `account.register.${provider}`
  const [, , activated] = await db.batch([
    db.prepare(`INSERT INTO social_identities(provider, subject_hash, user_id)
      VALUES (?, ?, (SELECT id FROM users WHERE id = ? AND email = ? AND role = 'reader' AND disabled = 1))`)
      .bind(provider, identity.subjectHash, reader.id, identity.email),
    db.prepare(`INSERT INTO audit_events(actor_id, action, target, reason)
      SELECT user_id, ?, ?, ? FROM social_identities WHERE provider = ? AND subject_hash = ? AND user_id = ?`)
      .bind(action, `user:${reader.id}`, legalVersion, provider, identity.subjectHash, reader.id),
    db.prepare(`UPDATE users SET disabled = 0 WHERE id = ? AND email = ? AND role = 'reader' AND disabled = 1
      AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id = users.id AND action = ? AND reason = ?)
      RETURNING id`).bind(reader.id, identity.email, action, legalVersion),
  ])
  if (!activated.results.length) return 'blocked'
  return await signInVerifiedUser(reader.id) ? 'signedIn' : 'blocked'
}
