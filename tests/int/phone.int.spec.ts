// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { migrations } from '@/migrations'
import { legalVersion } from '@/packages/legal/version'
import { registerReader } from '@/app/(frontend)/login/register'
import { bindEmail, login, recover, type AuthState } from '@/packages/identity/actions'
import { phoneEmail } from '@/packages/identity/addresses'
import { emailMode } from '@/packages/verification/channels'
import { down, up } from '@/migrations/20261218_010000_email'

const { payload, session, requestHeaders, viewer } = vi.hoisted(() => ({
  payload: {
    find: vi.fn(), create: vi.fn(), update: vi.fn(), login: vi.fn(),
    collections: { users: { config: { auth: { cookies: { secure: true }, tokenExpiration: 7200 } } } },
    config: { cookiePrefix: 'app' },
  },
  session: vi.fn(), requestHeaders: new Headers(), viewer: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/storage/server', () => ({ cms: async () => payload, database: async () => isolated ?? binding }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))
vi.mock('@payloadcms/next/auth', () => ({ logout: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => requestHeaders, cookies: async () => ({ set: session }) }))
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw new Error(path) } }))

let isolated: D1Database | undefined
let db: DatabaseSync
const binding = {
  prepare(sql: string) {
    const statement = db.prepare(sql)
    return { bind: (...values: SQLInputValue[]) => ({
      first: async () => statement.get(...values) ?? null,
      run: () => ({ meta: statement.run(...values) }),
    }) }
  },
  async batch(queries: { run(): unknown }[]) {
    db.exec('BEGIN')
    try {
      const results = queries.map(query => query.run())
      db.exec('COMMIT')
      return results
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  },
}
const migration = { db: { run: (sql: string) => db.exec(sql) } }
const phone = '+8613600000111'
const original = crypto.randomUUID()
const replacement = crypto.randomUUID()
const send = vi.fn<typeof fetch>()
const email = 'first+test@example.com'
const reader = { id: 41, phone: null, email, role: 'reader', disabled: false }
const checkout = '/checkout/3?returnTo=%2Fkb-note%2F7'

function sentCode() {
  const { text } = JSON.parse(String(send.mock.lastCall?.[1]?.body))
  return text.match(/\d{6}/)?.[0] ?? ''
}

function form(state?: AuthState, password = original) {
  const input = new FormData()
  input.set('consent', 'on')
  input.set('legalVersion', legalVersion)
  input.set('email', email.toUpperCase())
  input.set('returnTo', checkout)
  input.set('step', state ? 'verify' : 'request')
  if (state) {
    input.set('challenge', state.challenge ?? '')
    input.set('code', state.previewCode ?? sentCode())
    input.set('password', password)
  }
  return input
}

function sandbox() {
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_SANDBOX', '1')
  vi.stubEnv('OKB_SITE_URL', 'http://127.0.0.1:3451')
  requestHeaders.set('origin', 'http://127.0.0.1:3451')
}

function seed(role = 'reader', address = email, mobile: string | null = null) {
  db.prepare('INSERT INTO users(id, role, email, phone, passphrase) VALUES (?, ?, ?, ?, ?)')
    .run(reader.id, role, address, mobile, original)
}

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', send)
  vi.stubEnv('OKB_ENV', '')
  vi.stubEnv('OKB_LOCAL', '0')
  vi.stubEnv('OKB_SANDBOX', '0')
  vi.stubEnv('OKB_SITE_URL', 'https://read.example')
  vi.stubEnv('PAYLOAD_SECRET', crypto.randomUUID())
  vi.stubEnv('OKB_EMAIL_FROM', 'notify@example.com')
  vi.stubEnv('RESEND_API_KEY', crypto.randomUUID())
  requestHeaders.set('origin', 'https://read.example')
  send.mockImplementation(async () => Response.json({ id: crypto.randomUUID() }))
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, role TEXT, email TEXT UNIQUE, phone TEXT UNIQUE,
    passphrase TEXT, disabled INTEGER DEFAULT 0, updated_at TEXT);
    CREATE TABLE audit_events(actor_id INTEGER REFERENCES users(id), action TEXT, target TEXT, reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP)`)
  await up(migration as unknown as Parameters<typeof up>[0])
  payload.find.mockImplementation(async ({ where }) => ({
    docs: db.prepare('SELECT * FROM users WHERE email = ? OR phone = ?')
      .all(where.email?.equals ?? null, where.phone?.equals ?? null),
  }))
  payload.create.mockImplementation(async ({ data }) => {
    db.prepare('INSERT INTO users(id, role, email, passphrase, disabled) VALUES (?, ?, ?, ?, ?)')
      .run(reader.id, data.role, data.email, data.password, Number(data.disabled))
    return reader
  })
  payload.update.mockImplementation(async ({ id, data }) => {
    return db.prepare('UPDATE users SET passphrase = ? WHERE id = ? RETURNING *').get(data.password, id)
  })
  payload.login.mockImplementation(async ({ data }) => {
    const user = db.prepare('SELECT * FROM users WHERE passphrase = ? AND email = ?').get(data.password, data.email)
    return user ? { user, token: crypto.randomUUID() } : null
  })
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  await down(migration as unknown as Parameters<typeof down>[0])
  db.close()
})

describe('verified email registration and recovery', () => {
  it('activates and audits exactly one reader in migrated D1 with concurrent verification', async () => {
    sandbox()
    const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false, envFiles: [] })
    try {
      const d1 = proxy.env.D1
      isolated = d1
      for (const migration of migrations) {
        const run = (sql: string) => d1.prepare(sql).run()
        await migration.up({ db: { run } } as unknown as Parameters<typeof migration.up>[0])
      }
      payload.create.mockImplementation(async ({ data }) => {
        await d1.prepare('INSERT INTO users(id, email, role, disabled) VALUES (?, ?, ?, ?)')
          .bind(reader.id, data.email, data.role, Number(data.disabled)).run()
        return reader
      })
      payload.login.mockResolvedValue({ user: reader, token: crypto.randomUUID() })
      const state = await registerReader({}, form())
      expect(state.previewCode).toMatch(/^\d{6}$/)
      const results = await Promise.allSettled([registerReader({}, form(state)), registerReader({}, form(state))])
      expect(results.filter(r => r.status === 'rejected' && r.reason.message === checkout)).toHaveLength(1)
      expect(payload.create).toHaveBeenCalledOnce()
      const records = await d1.prepare(`SELECT users.id, users.disabled, audit_events.reason, audit_events.created_at
        FROM users JOIN audit_events ON actor_id = users.id WHERE action = 'account.register.email'`).all()
      expect(records.results).toEqual([{ id: reader.id, disabled: 0, reason: legalVersion, created_at: expect.any(String) }])
      expect(await d1.prepare('SELECT user_id FROM email_sandbox_users').first('user_id')).toBe(reader.id)
      payload.find.mockResolvedValue({ docs: [reader] })
      expect((await recover({}, form())).challenge).toBeTruthy()
      await d1.prepare("UPDATE users SET disabled = 1, email = 'gone@deleted.openknowbase.invalid' WHERE id = ?")
        .bind(reader.id).run()
      expect(await d1.prepare('SELECT user_id FROM email_sandbox_users').first()).toBeNull()
      expect(await d1.prepare('SELECT user_id FROM email_challenges').first()).toBeNull()
    } finally {
      isolated = undefined
      await proxy.dispose()
    }
  }, 30000)

  it('sends a server-side Resend request and consumes the verified address once', async () => {
    const state = await registerReader({}, form())
    expect(state).toEqual({ challenge: expect.any(String) })
    expect(payload.create).not.toHaveBeenCalled()
    const [url, options] = send.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' })
    const body = JSON.parse(String(options?.body))
    expect(body).toMatchObject({ from: 'notify@example.com', to: [email], subject: expect.stringContaining('Create account') })
    expect(sentCode()).toMatch(/^\d{6}$/)
    expect(String(options?.body)).not.toContain(original)
    const stored = db.prepare('SELECT * FROM email_challenges').get()!
    expect(JSON.stringify(stored)).not.toContain(email)
    expect(stored.proof).toMatch(/^[a-f0-9]{64}$/)
    const submit = form(state)
    submit.set('role', 'admin')
    await expect(registerReader({}, submit)).rejects.toThrow(checkout)
    expect(payload.create.mock.calls[0][0].data).toEqual({
      email, password: original, role: 'reader', disabled: true, creatorRequested: false,
    })
    expect(db.prepare('SELECT * FROM audit_events').all()).toEqual([{
      actor_id: reader.id, action: 'account.register.email', target: `user:${reader.id}`,
      reason: legalVersion, created_at: expect.any(String),
    }])
    expect(db.prepare('SELECT disabled FROM users').get()?.disabled).toBe(0)
    expect((await registerReader({}, submit)).error).toBeTruthy()
    expect(payload.create).toHaveBeenCalledOnce()
    expect(session).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledOnce()
  })

  it.each(["ABORT, 'offline'", 'IGNORE'])('requires current terms and a recorded audit before activation (%s)', async failure => {
    const stale = form()
    stale.set('legalVersion', 'old')
    expect((await registerReader({}, stale)).error).toContain('agreement')
    expect(send).not.toHaveBeenCalled()
    const state = await registerReader({}, form())
    const staleSubmit = form(state)
    staleSubmit.set('legalVersion', 'old')
    expect((await registerReader({}, staleSubmit)).error).toContain('agreement')
    expect(payload.create).not.toHaveBeenCalled()
    db.exec(`CREATE TRIGGER failed_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(${failure}); END`)
    expect((await registerReader({}, form(state))).error).toBeTruthy()
    expect(db.prepare('SELECT disabled FROM users').get()?.disabled).toBe(1)
    expect(payload.login).not.toHaveBeenCalled()
  })

  it('resets the original reader, clears old sessions, and logs in again with only the new password', async () => {
    sandbox()
    const fresh = await registerReader({}, form())
    expect(fresh.previewCode).toMatch(/^\d{6}$/)
    await expect(registerReader({}, form(fresh))).rejects.toThrow(checkout)
    const recovery = await recover({}, form())
    expect(recovery.previewCode).toMatch(/^\d{6}$/)
    const reset = form(recovery, replacement)
    const results = await Promise.allSettled([recover({}, reset), recover({}, reset)])
    expect(results.filter(result => result.status === 'rejected' && result.reason.message === checkout)).toHaveLength(1)
    expect(payload.update).toHaveBeenCalledOnce()
    expect(payload.update.mock.calls[0][0]).toMatchObject({ id: reader.id, data: {
      sessions: [], loginAttempts: 0, lockUntil: null, resetPasswordToken: null, resetPasswordExpiration: null,
    } })
    expect((await login({}, form(fresh))).error).toBeTruthy()
    await expect(login({}, reset)).rejects.toThrow(checkout)
    expect(session).toHaveBeenCalledTimes(3)
    expect(payload.create).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
  })

  it('never overwrites an existing address and does not enable simulated recovery for an unrelated reader', async () => {
    sandbox()
    seed()
    const state = await registerReader({}, form())
    expect((await registerReader({}, form(state, replacement))).error).toContain('signing in, resetting your password')
    const attempt = await recover({}, form())
    expect((await recover({}, form(attempt, replacement))).error).toBeTruthy()
    expect(payload.update).not.toHaveBeenCalled()
    expect(session).not.toHaveBeenCalled()
    await expect(login({}, form(state))).rejects.toThrow(checkout)
  })

  it.each(['reader', 'creator'])('recovers the original %s with a hosted code and ignores external redirects', async role => {
    seed(role)
    const state = await recover({}, form())
    expect(state).toEqual({ challenge: expect.any(String) })
    const reset = form(state, replacement)
    reset.set('returnTo', 'https://elsewhere.example')
    await expect(recover({}, reset)).rejects.toThrow('/account/orders')
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.update).toHaveBeenCalledOnce()
    await expect(login({}, reset)).rejects.toThrow('/account/library')
  })

  it.each([null, { role: 'admin' }, { disabled: true }, { id: 44 }, { email: 'other@example.org' }])(
    'rechecks the original account at reset and rejects a missing or changed identity %#', async changes => {
      if (changes) {
        seed()
        payload.find.mockResolvedValueOnce({ docs: [reader] }).mockResolvedValueOnce({ docs: [{ ...reader, ...changes }] })
      }
      const state = await recover({}, form())
      expect(state).toEqual({ challenge: expect.any(String) })
      expect((await recover({}, form(state, replacement))).error).toBeTruthy()
      expect(payload.update).not.toHaveBeenCalled()
      expect(payload.create).not.toHaveBeenCalled()
      expect(session).not.toHaveBeenCalled()
    },
  )

  it.each(['reader', 'creator'])('binds a legacy %s in place and retains both login methods and the original orders', async role => {
    sandbox()
    seed(role, phoneEmail(phone), phone)
    db.exec('CREATE TABLE orders(buyer_id INTEGER REFERENCES users(id)); INSERT INTO orders VALUES (41)')
    const legacy = { ...reader, phone, email: phoneEmail(phone), role }
    expect((await bindEmail({}, form())).error).toBeTruthy()
    viewer.mockResolvedValue(legacy)
    const state = await bindEmail({}, form())
    const confirm = form(state)
    confirm.delete('password')
    await expect(bindEmail({}, confirm)).rejects.toThrow('/account/profile')
    expect(db.prepare('SELECT id, phone, role, email FROM users JOIN orders ON users.id = orders.buyer_id').get())
      .toEqual({ id: reader.id, phone, role, email })
    expect(payload.create).not.toHaveBeenCalled()
    viewer.mockResolvedValue(null)
    await expect(login({}, form(state))).rejects.toThrow(checkout)
    const old = form(state)
    old.delete('email')
    old.set('phone', phone)
    await expect(login({}, old)).rejects.toThrow(checkout)
    const recovery = await recover({}, form())
    await expect(recover({}, form(recovery, replacement))).rejects.toThrow(checkout)
    expect((await login({}, old)).error).toBeTruthy()
  })

  it('binds proof to the signed-in user and never replaces an occupied email', async () => {
    sandbox()
    seed('reader', phoneEmail(phone), phone)
    const legacy = { ...reader, phone, email: phoneEmail(phone) }
    viewer.mockResolvedValue(legacy)
    const state = await bindEmail({}, form())
    viewer.mockResolvedValue({ ...legacy, id: 42 })
    expect((await bindEmail({}, form(state))).error).toBeTruthy()
    viewer.mockResolvedValue(legacy)
    const occupied = form()
    occupied.set('email', 'taken@example.com')
    const again = await bindEmail({}, occupied)
    db.prepare('INSERT INTO users(id, email) VALUES (?, ?)').run(42, 'taken@example.com')
    const verify = form(again)
    verify.set('email', 'taken@example.com')
    expect((await bindEmail({}, verify)).error).toBeTruthy()
    expect(db.prepare('SELECT email FROM users WHERE id = 41').get()?.email).toBe(legacy.email)
    expect(db.prepare('SELECT email FROM users WHERE id = 42').get()?.email).toBe('taken@example.com')
  })

  it('preserves the user and explains how to continue if automatic login fails', async () => {
    sandbox()
    const state = await registerReader({}, form())
    payload.login.mockRejectedValueOnce(new Error('unavailable'))
    expect((await registerReader({}, form(state))).error).toContain('Registration complete')
    expect(payload.create).toHaveBeenCalledOnce()
    await expect(login({}, form(state))).rejects.toThrow(checkout)
  })
})

describe('email verification boundaries', () => {
  it('fails closed on missing settings, a non-local sandbox, or a direct unverified registration', async () => {
    const direct = form()
    direct.delete('step')
    direct.set('password', original)
    expect((await registerReader({}, direct)).error).toBeTruthy()
    requestHeaders.set('origin', 'https://other.example')
    expect((await registerReader({}, form())).error).toBeTruthy()
    requestHeaders.set('origin', 'https://read.example')
    vi.stubEnv('OKB_LOCAL', '1')
    vi.stubEnv('OKB_SANDBOX', '1')
    expect(emailMode()).toBe('disabled')
    expect((await registerReader({}, direct)).error).toBeTruthy()
    vi.stubEnv('OKB_LOCAL', '0')
    vi.stubEnv('OKB_SANDBOX', '0')
    vi.stubEnv('RESEND_API_KEY', '')
    expect((await registerReader({}, form())).error).toContain('unavailable')
    expect((await recover({}, form())).error).toContain('unavailable')
    expect(send).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it.each(['production', 'staging'])('disables local codes when %s has conflicting flags', async environment => {
    sandbox()
    vi.stubEnv('OKB_ENV', environment)
    expect(emailMode()).toBe('disabled')
    expect((await registerReader({}, form())).error).toContain('unavailable')
    expect(send).not.toHaveBeenCalled()
  })

  it('limits concurrent sends, binds the address and purpose, and expires a code after five minutes', async () => {
    vi.useFakeTimers()
    const results = await Promise.all([registerReader({}, form()), registerReader({}, form())])
    expect(results.filter(r => r.error?.includes('Too many requests'))).toHaveLength(1)
    const state = results.find(r => r.challenge)!
    const other = form(state)
    other.set('email', 'someone@example.com')
    expect((await registerReader({}, other)).error).toBeTruthy()
    expect((await recover({}, form(state))).error).toBeTruthy()
    vi.advanceTimersByTime(300000)
    expect((await registerReader({}, form(state))).error).toBeTruthy()
    expect(send).toHaveBeenCalledOnce()
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('refuses internal aliases, a direct signup, missing consent and invalid passwords', async () => {
    sandbox()
    const direct = form()
    direct.delete('step')
    direct.set('password', original)
    expect((await registerReader({}, direct)).error).toBeTruthy()
    for (const address of [phoneEmail(phone), 'test@invalid.invalid', 'closed@deleted.openknowbase.invalid']) {
      const input = form()
      input.set('email', address)
      expect((await registerReader({}, input)).error).toBeTruthy()
      expect((await recover({}, input)).error).toBeTruthy()
    }
    const state = await registerReader({}, form())
    const unconfirmed = form(state)
    unconfirmed.delete('consent')
    expect((await registerReader({}, unconfirmed)).error).toContain('accept')
    for (const invalid of ['short', ' '.repeat(8), 'x'.repeat(129)]) {
      expect((await registerReader({}, form(state, invalid))).error).toContain('8–128 characters')
    }
    expect(payload.create).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('limits wrong attempts on the server and prevents a later correct submission', async () => {
    const state = await registerReader({}, form())
    const wrong = form(state)
    wrong.set('code', sentCode() === '000000' ? '000001' : '000000')
    for (let n = 0; n < 5; n++) {
      const result = await registerReader({}, wrong)
      expect(result.error).toBeTruthy()
      expect(result.challenge).toBe(n < 4 ? state.challenge : undefined)
    }
    expect((await registerReader({}, form(state))).error).toBeTruthy()
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('replaces old challenges, shares production limits across purposes, and resets the hourly cap', async () => {
    vi.useFakeTimers()
    const state = await registerReader({}, form())
    expect((await recover({}, form())).error).toContain('Too many requests')
    for (let n = 1; n < 5; n++) {
      vi.advanceTimersByTime(60000)
      expect((await recover({}, form())).challenge).toBeTruthy()
    }
    expect((await registerReader({}, form(state))).error).toBeTruthy()
    vi.advanceTimersByTime(60000)
    expect((await registerReader({}, form())).error).toContain('Too many requests')
    expect(send).toHaveBeenCalledTimes(5)
    vi.advanceTimersByTime(3300000)
    expect((await registerReader({}, form())).challenge).toBeTruthy()
  })

  it('limits sends across distinct addresses at one source and keeps the IP out of storage', async () => {
    sandbox()
    requestHeaders.set('cf-connecting-ip', '192.0.2.1')
    try {
      for (let i = 0; i < 30; i++) {
        const request = form()
        request.set('email', `user${i}@example.com`)
        expect((await registerReader({}, request)).challenge).toBeTruthy()
      }
      expect((await registerReader({}, form())).error).toContain('Too many requests')
      expect(JSON.stringify(db.prepare('SELECT * FROM email_limits').all())).not.toContain('192.0.2.1')
    } finally {
      requestHeaders.delete('cf-connecting-ip')
    }
  })

  it('does not change the password if the verification store is unavailable', async () => {
    seed()
    const state = await recover({}, form())
    db.exec('ALTER TABLE email_challenges RENAME TO unavailable')
    try {
      expect((await recover({}, form(state, replacement))).error).toContain('unavailable')
    } finally {
      db.exec('ALTER TABLE unavailable RENAME TO email_challenges')
    }
    expect(payload.update).not.toHaveBeenCalled()
    expect(session).not.toHaveBeenCalled()
  })

  it('rejects missing consent, provider errors and outages without echoing provider data', async () => {
    vi.useFakeTimers()
    const request = form()
    request.delete('consent')
    expect((await registerReader({}, request)).error).toContain('accept')
    expect(send).not.toHaveBeenCalled()
    send.mockRejectedValueOnce(new Error(email)).mockResolvedValueOnce(Response.json({ email }, { status: 503 }))
    for (const action of [registerReader, recover]) {
      const state = await action({}, form())
      expect(state.error).toContain('unavailable')
      expect(JSON.stringify(state)).not.toContain(email)
      vi.advanceTimersByTime(60000)
    }
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
    expect(session).not.toHaveBeenCalled()
  })
})
