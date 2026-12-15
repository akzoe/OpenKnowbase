import { describe, expect, it } from 'vitest'

import { incrementLoginAttempts } from '../../node_modules/payload/dist/auth/strategies/local/incrementLoginAttempts.js'

type AttemptArgs = Parameters<typeof incrementLoginAttempts>[0]
const asCollection = (value: unknown) => value as AttemptArgs['collection']
const asPayload = (value: unknown) => value as AttemptArgs['payload']
const asUser = (value: unknown) => value as AttemptArgs['user']

const lockTime = 600_000
const maxLoginAttempts = 5

const collection = {
  slug: 'users',
  auth: {
    lockTime,
    maxLoginAttempts,
    useSessions: true,
  },
}

type Session = {
  id: string
  createdAt: string
  expiresAt: string
}

type Row = {
  loginAttempts: number
  lockUntil: string | null
  sessions: Session[]
  hash: string
  updatedAt?: string
}

/**
 * In-memory stand-in for the users row. `$inc` is applied immediately, the
 * same way the database applies it, so two overlapping callers keep the
 * snapshots they already read.
 */
function createDb(initial: Row) {
  const row: Row = {
    ...initial,
    sessions: initial.sessions.map((session) => ({ ...session })),
  }
  const writes: Record<string, unknown>[] = []

  const payload = {
    db: {
      async updateOne({ data }: { data: Record<string, unknown> }) {
        writes.push(data)
        const attemptUpdate = data.loginAttempts
        if (
          attemptUpdate &&
          typeof attemptUpdate === 'object' &&
          '$inc' in attemptUpdate &&
          typeof attemptUpdate.$inc === 'number'
        ) {
          row.loginAttempts += attemptUpdate.$inc
          if ('lockUntil' in data) row.lockUntil = data.lockUntil as string | null
          return { loginAttempts: row.loginAttempts, lockUntil: row.lockUntil }
        }

        if (typeof data.loginAttempts === 'number') row.loginAttempts = data.loginAttempts
        if ('lockUntil' in data) row.lockUntil = data.lockUntil as string | null
        if (Array.isArray(data.sessions)) row.sessions = data.sessions as Session[]
        if (typeof data.hash === 'string') row.hash = data.hash
        if (typeof data.updatedAt === 'string') row.updatedAt = data.updatedAt
        return { loginAttempts: row.loginAttempts, lockUntil: row.lockUntil }
      },
      async findOne() {
        return { sessions: row.sessions.map((session) => ({ ...session })) }
      },
    },
  }

  return { row, writes, payload }
}

function session(ageMs: number): Session {
  const now = Date.now()
  return {
    id: `s-${ageMs}`,
    createdAt: new Date(now - ageMs).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
  }
}

function snapshot(sessions: Session[]) {
  return {
    id: 1,
    email: 'dev@payloadcms.com',
    hash: 'original-hash',
    salt: 'original-salt',
    loginAttempts: 3,
    lockUntil: null as string | null,
    sessions,
    resetPasswordToken: 'reset-token',
  }
}

describe('incrementLoginAttempts session sweep', () => {
  it('keeps the lock when two stale failures cross the threshold together', async () => {
    const kept = session(60_000)
    const db = createDb({
      loginAttempts: 3,
      lockUntil: null,
      sessions: [kept],
      hash: 'original-hash',
    })
    const first = snapshot([kept])
    const second = snapshot([kept])

    await Promise.all([
      incrementLoginAttempts({ collection: asCollection(collection), payload: asPayload(db.payload), user: asUser(first) }),
      incrementLoginAttempts({ collection: asCollection(collection), payload: asPayload(db.payload), user: asUser(second) }),
    ])

    expect(db.row.loginAttempts).toBe(maxLoginAttempts)
    expect(db.row.lockUntil).toEqual(expect.any(String))
    expect(new Date(db.row.lockUntil!).getTime()).toBeGreaterThan(Date.now())
    expect(db.row.hash).toBe('original-hash')
    expect(db.row.sessions.map((item) => item.id)).toEqual([kept.id])
    expect([first.loginAttempts, second.loginAttempts].sort()).toEqual([3, 4])
    expect(first.lockUntil).toBeNull()
    expect(second.lockUntil).toBeNull()

    const sweepWrites = db.writes.filter((write) => 'sessions' in write)
    expect(sweepWrites).toHaveLength(1)
    expect(Object.keys(sweepWrites[0]).sort()).toEqual(['sessions', 'updatedAt'])
  })

  it('drops sessions from the last 20 seconds without unlocking the account', async () => {
    const fresh = session(1_000)
    const db = createDb({
      loginAttempts: 3,
      lockUntil: null,
      sessions: [fresh],
      hash: 'original-hash',
    })

    await Promise.all([
      incrementLoginAttempts({
        collection: asCollection(collection),
        payload: asPayload(db.payload),
        user: asUser(snapshot([fresh])),
      }),
      incrementLoginAttempts({
        collection: asCollection(collection),
        payload: asPayload(db.payload),
        user: asUser(snapshot([fresh])),
      }),
    ])

    expect(db.row.loginAttempts).toBe(maxLoginAttempts)
    expect(new Date(db.row.lockUntil!).getTime()).toBeGreaterThan(Date.now())
    expect(db.row.sessions).toEqual([])
    expect(db.row.hash).toBe('original-hash')
  })

  it('locks on a single failure that already expects to reach the threshold', async () => {
    const kept = session(60_000)
    const db = createDb({
      loginAttempts: 4,
      lockUntil: null,
      sessions: [kept],
      hash: 'original-hash',
    })

    await incrementLoginAttempts({
      collection: asCollection(collection),
      payload: asPayload(db.payload),
      user: asUser({
        id: 1,
        loginAttempts: 4,
        lockUntil: null,
        sessions: [kept],
        hash: 'original-hash',
      }),
    })

    expect(db.row.loginAttempts).toBe(maxLoginAttempts)
    expect(new Date(db.row.lockUntil!).getTime()).toBeGreaterThan(Date.now())
    expect(db.row.sessions.map((item) => item.id)).toEqual([kept.id])
    expect(db.writes.some((write) => 'sessions' in write)).toBe(false)
  })
})
