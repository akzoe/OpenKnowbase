import 'server-only'
import { createHmac, randomInt } from 'node:crypto'
import { headers } from 'next/headers'
import { legalVersion } from '@/packages/legal/version'
import { cms, database } from '@/packages/storage/server'
import { emailMode } from '../channels'
import { sendEmailCode, type EmailPurpose } from './delivery'
import { normalizeEmail } from '@/packages/identity/addresses'
import { siteOrigin } from '@/packages/http/origin'

export const unavailable = 'Email verification is unavailable. Try again later.'
const invalid = 'Code invalid or expired. Check it or request another.'
const limited = 'Too many requests. Wait 60 seconds before trying again. If you reached the hourly limit, try again later.'

function digest(value: string) {
  const key = process.env.PAYLOAD_SECRET
  if (!key) throw new Error('Missing signing key')
  return createHmac('sha256', key).update(`openknowbase:email:v1:${value}`).digest('hex')
}

function codeProof(purpose: EmailPurpose, id: string, code: string) {
  return digest(`${purpose}:${purpose === 'register' ? legalVersion : ''}:${id}:${code}`)
}

async function reserve(db: D1Database, scope: string, limit: number, cooldown: number, now: number) {
  return db.prepare(`INSERT INTO email_limits(scope, requests, next_send, expires) VALUES (?, 1, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET requests = requests + 1, next_send = excluded.next_send
    WHERE requests < ? AND next_send <= ? RETURNING requests`)
    .bind(scope, now + cooldown, now + 3600000, limit, now).first()
}

export async function recoverableUser(email: string) {
  const payload = await cms()
  const { docs } = await payload.find({
    collection: 'users', depth: 0, limit: 1, where: { email: { equals: email } },
    select: { email: true, role: true, disabled: true },
  })
  const user = docs[0]
  if (!user || !['reader', 'creator'].includes(user.role) || user.disabled || user.email !== email) return null
  if (emailMode() === 'sandbox') {
    const db = await database()
    const allowed = await db.prepare('SELECT 1 FROM email_sandbox_users WHERE user_id = ?').bind(user.id).first()
    if (!allowed) return null
  }
  return user.id
}

export async function requestEmailCode(purpose: EmailPurpose, email: string, actor?: number) {
  const mode = emailMode()
  const request = await headers()
  if (mode === 'disabled' || normalizeEmail(email) !== email || request.get('origin') !== siteOrigin()) {
    return { error: unavailable }
  }
  const db = await database()
  const now = Date.now()
  const scope = digest(`${mode}:${email}`)
  const limitKey = mode === 'sandbox' ? digest(`${purpose}:${scope}`) : scope
  const ip = digest(`ip:${request.get('cf-connecting-ip') || 'unknown'}`)
  await db.batch([
    db.prepare('DELETE FROM email_limits WHERE expires <= ?').bind(now),
    db.prepare('DELETE FROM email_challenges WHERE expires <= ?').bind(now),
  ])
  if (!await reserve(db, ip, 30, 0, now) || !await reserve(db, limitKey, 5, 60000, now)) {
    return { error: limited }
  }
  const userId = purpose === 'recover' ? await recoverableUser(email) : actor ?? null
  const id = crypto.randomUUID()
  const code = randomInt(1000000).toString().padStart(6, '0')
  if (mode === 'resend') await sendEmailCode(purpose, email, code)
  await db.prepare(`INSERT INTO email_challenges(scope, id, purpose, proof, user_id, expires) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET id = excluded.id, purpose = excluded.purpose, proof = excluded.proof,
    user_id = excluded.user_id, attempts = 0, expires = excluded.expires`)
    .bind(scope, id, purpose, codeProof(purpose, id, code), userId, now + 300000).run()
  return mode === 'sandbox' ? { challenge: id, previewCode: code } : { challenge: id }
}

export async function verifyEmailCode(purpose: EmailPurpose, email: string, id: string, code: string) {
  const mode = emailMode()
  if (mode === 'disabled' || normalizeEmail(email) !== email || (await headers()).get('origin') !== siteOrigin()) {
    return { error: unavailable }
  }
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^\d{6}$/.test(code)) return { error: invalid }
  const db = await database()
  const scope = digest(`${mode}:${email}`)
  const proof = codeProof(purpose, id, code)
  const result = await db.prepare(`UPDATE email_challenges
    SET attempts = attempts + 1, expires = CASE WHEN proof = ? THEN 0 ELSE expires END
    WHERE scope = ? AND id = ? AND purpose = ? AND attempts < 5 AND expires > ?
    RETURNING user_id, attempts, expires`)
    .bind(proof, scope, id, purpose, Date.now()).first<{ user_id: number | null; attempts: number; expires: number }>()
  if (result?.expires === 0) return { userId: result.user_id }
  return result && result.attempts < 5 ? { error: invalid, challenge: id } : { error: invalid }
}
