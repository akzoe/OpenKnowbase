import { createHash, randomBytes } from 'node:crypto'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from 'jose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { legalVersion } from '@/packages/legal/version'
import { POST as start } from '@/app/api/auth/social/start/route'
import { POST as receive } from '@/app/api/auth/social/[provider]/callback/route'
import { GET as complete } from '@/app/api/auth/social/complete/route'
import { acceptIdentity, linkedProviders } from '@/packages/social/accounts'
import { feedbackCookie, type Provider } from '@/packages/social/login'
import { down, up } from '@/migrations/20261218_020000_social'
import * as emailIndex from '@/migrations/20261226_040000_users_email_nocase'

const { viewer, signIn, create, jar, set } = vi.hoisted(() => ({
  viewer: vi.fn(), signIn: vi.fn(), create: vi.fn(), jar: new Map<string, string>(), set: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({
  get: (key: string) => ({ value: jar.get(key) }), set,
}) }))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/identity/login', () => ({ signInVerifiedUser: signIn }))
vi.mock('@/packages/storage/server', () => ({ cms: async () => ({ create }), database: async () => binding }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))

let db: DatabaseSync
const binding = {
  prepare(sql: string) {
    const statement = db.prepare(sql)
    return { bind: (...values: SQLInputValue[]) => ({
      first: async () => statement.get(...values) ?? null,
      all: async () => ({ results: statement.all(...values) }),
      run: async () => ({ results: statement.all(...values) }),
    }) }
  },
  async batch(queries: { run(): Promise<unknown> }[]) {
    db.exec('BEGIN')
    try {
      const results = []
      for (const query of queries) results.push(await query.run())
      db.exec('COMMIT')
      return results
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  },
}
const migration = { db: { run: (sql: string) => db.exec(sql) } }
const send = vi.fn<typeof fetch>()
const keys = await generateKeyPair('RS256')
const apple = await generateKeyPair('ES256', { extractable: true })
const jwk = { ...await exportJWK(keys.publicKey), kid: 'test', alg: 'RS256' }
const origin = 'https://read.example'
const email = 'reader@example.org'
const creator = { id: 8, role: 'creator', email }
const randomToken = () => randomBytes(32).toString('base64url')
const subject = randomToken()
const checkout = '/checkout/3?returnTo=%2Fkb-note%2F7'
const googleSecret = randomToken()
const callback = (provider: Provider) => `${origin}/api/auth/social/${provider}/callback`
const status = () => jar.get(feedbackCookie)
const location = (response: Response) => response.headers.get('location')!

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', send)
  vi.stubEnv('OKB_SITE_URL', origin)
  vi.stubEnv('OKB_GOOGLE_CLIENT_ID', 'google-client')
  vi.stubEnv('OKB_GOOGLE_CLIENT_SECRET', googleSecret)
  vi.stubEnv('OKB_APPLE_CLIENT_ID', 'apple-client')
  vi.stubEnv('OKB_APPLE_KEY_ID', 'apple-key')
  vi.stubEnv('OKB_APPLE_TEAM_ID', 'apple-team')
  vi.stubEnv('OKB_APPLE_PRIVATE_KEY', (await exportPKCS8(apple.privateKey)).replaceAll('\n', '\\n'))
  jar.clear()
  set.mockImplementation((key, value, options) => {
    if (options.maxAge === 0) jar.delete(key)
    else jar.set(key, value)
  })
  viewer.mockResolvedValue(null)
  signIn.mockResolvedValue(true)
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL, disabled INTEGER DEFAULT 0);
    CREATE TABLE audit_events (actor_id INTEGER, action TEXT, target TEXT, reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP)`)
  await up(migration as never)
  create.mockImplementation(async ({ data }) => {
    const { lastInsertRowid } = db.prepare('INSERT INTO users (email, role, disabled) VALUES (?, ?, ?)')
      .run(data.email, data.role, Number(data.disabled))
    return { id: Number(lastInsertRowid) }
  })
})

afterEach(async () => {
  await down(migration as never)
  db.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function begin(provider: Provider, overrides = {}, source = origin) {
  const body = new URLSearchParams({ provider, legalVersion, consent: 'on', intent: 'login', returnTo: checkout, ...overrides })
  return start(new Request(`${origin}/api/auth/social/start`, { method: 'POST', body, headers: { origin: source } }))
}

async function authorize(provider: Provider, overrides = {}) {
  const response = await begin(provider, overrides)
  expect(response.status).toBe(303)
  const url = new URL(location(response))
  expect(url.origin).toBe(provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com')
  const params = url.searchParams
  expect(params.get('client_id')).toBe(`${provider}-client`)
  expect(params.get('redirect_uri')).toBe(callback(provider))
  expect(params.get('response_type')).toBe('code')
  expect(params.get('response_mode')).toBe('form_post')
  expect(params.get('state')).not.toBe(params.get('nonce'))
  return params
}

async function post(provider: Provider, params: URLSearchParams, code = randomToken()) {
  const body = new URLSearchParams({ state: params.get('state')!, code, user: JSON.stringify({ email: 'fake@example.com' }) })
  const response = await receive(new Request(callback(provider), { method: 'POST', body }), {
    params: Promise.resolve({ provider }),
  })
  expect(response.status).toBe(303)
  expect(location(response)).toBe(`${origin}/api/auth/social/complete`)
  expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  return code
}

async function respond(provider: Provider, params: URLSearchParams, claims = {}, invalidSignature = false) {
  const key = invalidSignature ? (await generateKeyPair('RS256')).privateKey : keys.privateKey
  const token = await new SignJWT({
    nonce: params.get('nonce'), sub: subject, aud: `${provider}-client`,
    iss: provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com',
    exp: Math.floor(Date.now() / 1000) + 300, email: email.toUpperCase(),
    email_verified: provider === 'apple' ? 'true' : true, ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuedAt().sign(key)
  send.mockImplementation(async url => {
    if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs' || String(url) === 'https://appleid.apple.com/auth/keys') {
      return Response.json({ keys: [jwk] })
    }
    return Response.json({ id_token: token })
  })
  return complete()
}

describe('Google and Apple authorization code flows', () => {
  it.each(['google', 'apple'] as const)('checks %s credentials, binds once and keeps the same owner after an email change', async provider => {
    const params = await authorize(provider)
    expect(set).toHaveBeenCalledWith(expect.stringMatching(/^__Host-/), expect.any(String),
      expect.objectContaining({ secure: true, httpOnly: true, sameSite: 'lax', maxAge: 600 }))
    const code = await post(provider, params)
    const savedCookies = new Map(jar)
    const result = await respond(provider, params)
    expect(location(result)).toBe(checkout)
    expect(result.headers.get('cache-control')).toBe('no-store')
    const [url, options] = send.mock.calls[0]
    const body = options?.body as URLSearchParams
    expect(body.get('code')).toBe(code)
    expect(body.get('redirect_uri')).toBe(callback(provider))
    expect(options?.redirect).toBe('error')
    if (provider === 'google') {
      expect(url).toBe('https://oauth2.googleapis.com/token')
      expect(params.get('code_challenge_method')).toBe('S256')
      const challenge = createHash('sha256').update(body.get('code_verifier')!).digest('base64url')
      expect(params.get('code_challenge')).toBe(challenge)
      expect(body.get('client_secret')).toBe(googleSecret)
    } else {
      expect(url).toBe('https://appleid.apple.com/auth/token')
      const verified = await jwtVerify(body.get('client_secret')!, apple.publicKey, {
        issuer: 'apple-team', audience: 'https://appleid.apple.com', subject: 'apple-client', algorithms: ['ES256'],
      })
      expect(verified.protectedHeader.kid).toBe('apple-key')
      expect(verified.payload.exp! - verified.payload.iat!).toBe(300)
    }
    expect(create.mock.calls[0][0].data).toMatchObject({ email, role: 'reader', disabled: true })
    expect(db.prepare('SELECT disabled FROM users WHERE id = 1').get()).toEqual({ disabled: 0 })
    expect(await linkedProviders(1)).toEqual([provider])
    expect(signIn).toHaveBeenCalledWith(1)
    for (const [name, value] of savedCookies) jar.set(name, value)
    send.mockClear()
    await complete()
    expect(status()).toBe('expired')
    expect(send).not.toHaveBeenCalled()
    const again = await authorize(provider, { returnTo: '//elsewhere.example' })
    await post(provider, again)
    expect(location(await respond(provider, again, { email: 'other@example.org' }))).toBe('/account/library')
    expect(create).toHaveBeenCalledTimes(1)
    expect(signIn).toHaveBeenCalledTimes(2)
    expect(db.prepare('SELECT email FROM users').get()).toEqual({ email })
    expect(db.prepare('SELECT * FROM audit_events').all()).toEqual([{
      actor_id: 1, target: 'user:1', action: `account.register.${provider}`, reason: legalVersion, created_at: expect.any(String),
    }])
  })

  it.each(['social_identities', 'audit_events'])('keeps the reader disabled if %s cannot be written', async table => {
    db.exec(`CREATE TRIGGER fail_registration BEFORE INSERT ON ${table}
      BEGIN SELECT RAISE(ABORT, 'unavailable'); END`)
    const params = await authorize('google')
    await post('google', params)
    await respond('google', params)
    expect(status()).toBe('failed')
    expect(db.prepare('SELECT disabled FROM users WHERE id = 1').get()).toEqual({ disabled: 1 })
    expect(await linkedProviders(1)).toEqual([])
    expect(db.prepare('SELECT * FROM audit_events').get()).toBeUndefined()
    db.exec('DROP TRIGGER fail_registration')
    const retry = await authorize('google')
    await post('google', retry)
    await respond('google', retry)
    expect(create).toHaveBeenCalledTimes(1)
    expect(db.prepare('SELECT disabled FROM users WHERE id = 1').get()).toEqual({ disabled: 1 })
    expect(signIn).not.toHaveBeenCalled()
  })

  it('requires consent, matching origin, configuration and a current account for linking', async () => {
    expect((await begin('apple', {}, 'https://other.example')).status).toBe(403)
    await begin('google', { legalVersion: 'superseded' })
    expect(status()).toBe('consent')
    await begin('google', { consent: '' })
    expect(status()).toBe('consent')
    await begin('google', { intent: 'link' })
    expect(status()).toBe('blocked')
    vi.stubEnv('OKB_APPLE_PRIVATE_KEY', '')
    await begin('apple')
    expect(status()).toBe('config')
    vi.stubEnv('OKB_GOOGLE_CLIENT_SECRET', '')
    await begin('google')
    expect(status()).toBe('config')
    expect(db.prepare('SELECT * FROM social_flows').get()).toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })

  it('preserves the original page on cancellation without contacting the token endpoint', async () => {
    const params = await authorize('apple')
    const body = new URLSearchParams({ state: params.get('state')!, error: 'user_cancelled_authorize' })
    await receive(new Request(callback('apple'), { method: 'POST', body }), { params: Promise.resolve({ provider: 'apple' }) })
    expect(location(await complete())).toBe(`/login?returnTo=${encodeURIComponent(checkout)}`)
    expect(status()).toBe('expired')
    expect(send).not.toHaveBeenCalled()
    expect(db.prepare('SELECT * FROM social_flows').get()).toBeUndefined()
  })

  it.each(['browser', 'provider', 'state', 'expiry', 'account'])('rejects a different %s before token exchange', async change => {
    if (change === 'account') {
      db.prepare("INSERT INTO users VALUES (8, ?, 'creator', 0)").run(email)
      viewer.mockResolvedValue(creator)
    }
    const params = await authorize('apple', { intent: change === 'account' ? 'link' : 'login' })
    if (change === 'browser') await authorize('apple')
    if (change === 'state') params.set('state', randomToken())
    if (change === 'expiry') db.exec('UPDATE social_flows SET expires = 0')
    if (change === 'account') viewer.mockResolvedValue({ ...creator, id: 9 })
    await post(change === 'provider' ? 'google' : 'apple', params)
    await complete()
    expect(status()).toBe('expired')
    expect(send).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it.each([
    { iss: 'https://other.example' }, { aud: 'another-client' }, { azp: 'another-client' }, { exp: 1 },
    { nonce: 'different' }, { sub: '' }, { email_verified: false }, { email_verified: 'false' },
    { email: 'someone@phone.openknowbase.invalid' }, { email: 'bad.invalid' }, { signature: false },
  ])('does not authorize with invalid claims or signature %o', async claims => {
    const params = await authorize('google')
    await post('google', params)
    await respond('google', params, claims, 'signature' in claims)
    expect(['failed', 'email']).toContain(status())
    expect(create).not.toHaveBeenCalled()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('indexes existing email variants without changing ownership or uniqueness across rollback', async () => {
    const insert = db.prepare("INSERT INTO users (email, role) VALUES (?, 'reader')")
    insert.run(email)
    insert.run(email.toUpperCase())
    const identity = { email: 'Reader@example.org', subjectHash: subject }
    const lookup = () => acceptIdentity('apple', identity, null)
    const plan = () => db.prepare('EXPLAIN QUERY PLAN SELECT id FROM users WHERE email = ? COLLATE NOCASE')
      .get(identity.email)?.detail

    expect(await lookup()).toBe('existing')
    await emailIndex.up(migration as never)
    expect(plan()).toMatch(/SEARCH users .*users_email_nocase_idx/)
    expect(await lookup()).toBe('existing')
    expect(() => insert.run(email)).toThrow(/UNIQUE/)

    await emailIndex.down(migration as never)
    expect(plan()).not.toContain('users_email_nocase_idx')
    expect(await lookup()).toBe('existing')
    expect(db.prepare('SELECT email FROM users ORDER BY id').all()).toEqual([{ email }, { email: email.toUpperCase() }])
    expect(() => insert.run(email)).toThrow(/UNIQUE/)
    expect(create).not.toHaveBeenCalled()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('requires explicit owner binding, refuses a mismatch and never replaces another subject', async () => {
    db.prepare("INSERT INTO users VALUES (8, ?, 'creator', 0)").run(email)
    const first = await authorize('apple')
    await post('apple', first)
    await respond('apple', first)
    expect(status()).toBe('existing')
    expect(await linkedProviders(8)).toEqual([])
    viewer.mockResolvedValue(creator)
    for (const [claims, result] of [[{ email: 'other@example.org' }, 'conflict'], [{}, 'linked'], [{ sub: randomToken() }, 'conflict']] as const) {
      const link = await authorize('apple', { intent: 'link' })
      await post('apple', link)
      expect(location(await respond('apple', link, claims))).toBe('/account/profile')
      expect(status()).toBe(result)
    }
    expect(await linkedProviders(8)).toEqual(['apple'])
    expect(signIn).not.toHaveBeenCalled()
    viewer.mockResolvedValue(null)
    const again = await authorize('apple')
    await post('apple', again)
    await respond('apple', again)
    expect(signIn).toHaveBeenCalledWith(8)
    expect(create).not.toHaveBeenCalled()
  })

  it('blocks disabled and admin accounts, disconnects closed readers and uses a new ID on re-registration', async () => {
    const first = await authorize('google')
    await post('google', first)
    await respond('google', first)
    signIn.mockClear()
    for (const changes of ["role = 'admin'", "role = 'reader', disabled = 1"]) {
      db.exec(`UPDATE users SET ${changes}`)
      const retry = await authorize('google')
      await post('google', retry)
      await respond('google', retry)
      expect(status()).toBe('blocked')
    }
    expect(signIn).not.toHaveBeenCalled()
    db.exec("UPDATE users SET email = 'closed@deleted.openknowbase.invalid'")
    expect(db.prepare('SELECT * FROM social_identities').get()).toBeUndefined()
    const fresh = await authorize('google')
    await post('google', fresh)
    await respond('google', fresh)
    expect(await linkedProviders(1)).toEqual([])
    expect(await linkedProviders(2)).toEqual(['google'])
    expect(signIn).toHaveBeenCalledWith(2)
  })
})
