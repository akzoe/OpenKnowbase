// @vitest-environment node
import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as login } from '@/app/(frontend)/api/auth/login/route'
import { POST as logout } from '@/app/(frontend)/api/auth/logout/route'
import { DELETE, GET, PATCH } from '@/app/(frontend)/api/v1/account/profile/route'
import { requireRole, viewer } from '@/packages/identity/session'
import { registerReader } from '@/app/(frontend)/login/register'
import { login as loginReader, lookupOrders } from '@/packages/identity/actions'
import { resolveGuestBuyer } from '@/packages/guest-orders/buyer'
import { normalizeEmail, normalizePhone, phoneEmail, safeReturnTo } from '@/packages/identity/addresses'
import { signInVerifiedUser } from '@/packages/identity/login'
import { requestSandboxCode, resetSandboxPassword, sandboxPhone } from '@/packages/verification/sandbox'

const { payload, jar, endSession, provenOrders, deleteAvatar } = vi.hoisted(() => ({
  payload: {
    auth: vi.fn(), login: vi.fn(), find: vi.fn(), findByID: vi.fn(), create: vi.fn(),
    update: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn(),
    collections: { users: { config: {
      slug: 'users', fields: [], hooks: { beforeLogin: [vi.fn()] },
      auth: { cookies: { secure: true }, tokenExpiration: 7200, useSessions: true },
    } } },
    config: {
      cookiePrefix: 'app', auth: { jwtOrder: ['Bearer'] },
      i18n: { fallbackLanguage: 'en', supportedLanguages: { en: { translations: {} } } },
    },
    secret: crypto.randomUUID(), db: { updateOne: vi.fn() },
  },
  jar: { set: vi.fn(), delete: vi.fn() },
  endSession: vi.fn(),
  provenOrders: vi.fn(),
  deleteAvatar: vi.fn(),
}))

vi.mock('@/packages/storage/server', () => ({
  cms: async () => payload,
  avatarBucket: async () => ({ delete: deleteAvatar }),
}))
vi.mock('@/packages/guest-orders/proof', () => ({ provenOrders }))
vi.mock('@payloadcms/next/auth', () => ({ logout: endSession }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ cookie: 'app-token=fixture' }),
  cookies: async () => jar,
}))
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw new Error(path) } }))

const site = 'http://127.0.0.1:3451'
const password = crypto.randomUUID()
const reader = {
  id: 17, collection: 'users', role: 'reader', phone: sandboxPhone,
  email: phoneEmail(sandboxPhone), disabled: false, username: 'reader_17',
}
const input = { phone: sandboxPhone, password, consent: true }

function request(body: unknown, origin = site) {
  return new Request(site, {
    method: 'POST', body: JSON.stringify(body), headers: { origin, 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', site)
  vi.stubEnv('PAYLOAD_SECRET', crypto.randomUUID())
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_SANDBOX', '1')
  payload.auth.mockResolvedValue({ user: reader })
  payload.login.mockResolvedValue({ token: 'fixture', user: reader })
  payload.find.mockResolvedValue({ docs: [reader] })
  payload.findByID.mockResolvedValue(reader)
  payload.forgotPassword.mockResolvedValue(crypto.randomUUID())
  payload.resetPassword.mockResolvedValue({ token: 'new-session', user: reader })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('phone login and navigation', () => {
  it('[L30] preserves admin KB targets with encoded navigation state and rejects invalid variants', async () => {
    await fc.assert(fc.property(
      fc.bigInt({ min: 1n, max: 999_999_999_999_999n }),
      fc.string({ maxLength: 40 }),
      (number, tab) => {
        const id = String(number)
        const suffix = `?${new URLSearchParams({ tab })}#notes`
        const fallback = '/admin/kbs'
        for (const page of ['new', id]) {
          const target = `/admin/kbs/${page}${suffix}`
          expect(safeReturnTo(target, fallback)).toBe(target)
          expect(safeReturnTo(`https://example.org${target}`, fallback)).toBe(fallback)
        }
        for (const page of ['0', `0${id}`, `-${id}`, id.padEnd(16, '0'), `${id}/more`, `new/${id}`]) {
          expect(safeReturnTo(`/admin/kbs/${page}${suffix}`, fallback)).toBe(fallback)
        }
      },
    ))
  })

  it('normalizes mainland phone numbers without accepting email as an identity', () => {
    expect(normalizePhone('138 0000 0099')).toBe(sandboxPhone)
    expect(normalizePhone('+86 138-0000-0099')).toBe(sandboxPhone)
    expect(normalizePhone('12800000099')).toBeNull()
    expect(normalizePhone(reader.email)).toBeNull()
    expect(reader.email).toBe('8613800000099@phone.openknowbase.invalid')
  })

  it('retains the purchase or reading target and falls back for other destinations', () => {
    for (const path of ['/admin/kbs/new', '/admin/kbs/42?tab=notes', '/kb-note/18.html#top', '/checkout/7?termDays=365&returnTo=%2Fkb-note%2F8']) {
      expect(safeReturnTo(path)).toBe(path)
    }
    for (const value of ['/admin/kbs/0', '/admin/kbs/bad', '/admin/kbs/42/other', 'https://example.org', '//example.org', '/\\example.org', '/%2Fexample.org',
      '/account/..//example.org', '/login', '/api/users', '/recover', '/learn/1', ['/account']]) {
      expect(safeReturnTo(value)).toBe('/account/library')
    }
  })

  it('checks origin, consent and account eligibility before setting any cookies', async () => {
    expect((await login(request(input, 'https://other.example'))).status).toBe(403)
    expect((await login(request({ ...input, consent: false }))).status).toBe(400)
    expect(payload.login).not.toHaveBeenCalled()
    payload.login.mockResolvedValueOnce({ user: { ...reader, disabled: true }, token: 'fixture' })
    expect((await login(request(input))).status).toBe(401)
    expect(jar.set).not.toHaveBeenCalled()
    expect(await (await login(request(input))).json()).toEqual({ success: true })
    expect(jar.set).toHaveBeenCalledWith('app-token', 'fixture', {
      path: '/', httpOnly: true, maxAge: 7200, secure: true, sameSite: 'lax',
    })
    expect((await logout(request({}))).status).toBe(200)
    expect(endSession).toHaveBeenCalledOnce()
    expect(jar.delete).toHaveBeenCalledWith('app-token')
  })

  it('rejects a disabled session and requires the exact requested role', async () => {
    payload.auth.mockResolvedValueOnce({ user: { ...reader, disabled: true } })
    expect(await viewer()).toBeNull()
    await expect(requireRole('admin')).rejects.toThrow('/account/library')
    payload.auth.mockResolvedValueOnce({ user: null })
    await expect(requireRole('creator')).rejects.toThrow('/login?returnTo=%2Fcreator-dashboard')
  })
})

describe('reader registration and checkout', () => {
  const checkout = '/checkout/7?termDays=365&returnTo=%2Fkb-note%2F8'
  function form() {
    const data = new FormData()
    data.set('phone', '138 0000 0099')
    data.set('password', password)
    data.set('consent', 'on')
    data.set('returnTo', checkout)
    return data
  }

  beforeEach(() => {
    payload.auth.mockResolvedValue({ user: null })
    payload.create.mockResolvedValue(reader)
  })

  it('keeps phone login and the checkout target but rejects unverified phone registration', async () => {
    const data = form()
    data.set('role', 'admin')
    expect((await registerReader({}, data)).error).toBeTruthy()
    expect(payload.create).not.toHaveBeenCalled()
    await expect(loginReader({}, data)).rejects.toThrow(checkout)
    expect(jar.set).toHaveBeenCalledOnce()
    data.set('returnTo', 'https://other.example')
    await expect(loginReader({}, data)).rejects.toThrow('/account/library')
  })

  it('accepts normalized public email only and rejects mixed credentials or internal aliases', async () => {
    const email = 'reader+mail@example.com'
    expect(normalizeEmail(' Reader+Mail@EXAMPLE.COM ')).toBe(email)
    for (const address of [reader.email, 'a@deleted.openknowbase.INVALID', 'a@site.invalid',
      'a@site.invalid.', 'a@@example.com', 'a@localhost', 'a\\n@example.org', 'a@site.com,other@site.com']) {
      expect(normalizeEmail(address)).toBeNull()
      expect((await login(request({ email: address, password, consent: true }))).status).toBe(400)
    }
    expect((await login(request({ ...input, email }))).status).toBe(400)
    expect(payload.login).not.toHaveBeenCalled()
    payload.login.mockResolvedValueOnce({ token: 'fixture', user: { ...reader, email, phone: null } })
    expect((await login(request({ email: email.toUpperCase(), password, consent: true }))).status).toBe(200)
    expect(payload.login).toHaveBeenCalledWith({ collection: 'users', data: { email, password }, depth: 0 })
    expect(jar.set).toHaveBeenCalledOnce()
  })
})

describe('verified social login', () => {
  const social = { ...reader, email: 'reader@example.com', phone: null }
  it.each(['reader', 'creator'])('uses a Payload session that can be revoked for a %s', async role => {
    const { JWTAuthentication } = await import('payload')
    const user = { ...social, role, sessions: [{ id: crypto.randomUUID(), expiresAt: new Date(Date.now() + 60000) }] }
    payload.findByID.mockImplementation(async () => ({ ...user }))
    let written: string[] = []
    payload.db.updateOne.mockImplementation(async ({ data }) => {
      written = Object.keys(data).sort()
      user.sessions = data.sessions
    })
    expect(await signInVerifiedUser(user.id)).toBe(true)
    expect(payload.collections.users.config.hooks.beforeLogin[0]).toHaveBeenCalledOnce()
    expect(payload.login).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
    expect(user.sessions).toHaveLength(2)
    expect(written).toEqual(['id', 'sessions', 'updatedAt'])
    const headers = new Headers({ authorization: `Bearer ${jar.set.mock.calls[0][1]}` })
    const verify = () => JWTAuthentication({ headers, payload } as unknown as Parameters<typeof JWTAuthentication>[0])
    expect((await verify()).user?.id).toBe(user.id)
    user.sessions = []
    expect((await verify()).user).toBeNull()
  })

  it('refuses missing, locked, disabled, closed and administrative accounts', async () => {
    for (const candidate of [null, { ...social, role: 'admin' }, { ...social, disabled: true },
      { ...social, lockUntil: new Date(Date.now() + 60000).toISOString() },
      { ...social, email: 'gone@deleted.openknowbase.invalid' }]) {
      payload.findByID.mockResolvedValueOnce(candidate)
      expect(await signInVerifiedUser(reader.id)).toBe(false)
    }
    expect(payload.db.updateOne).not.toHaveBeenCalled()
    expect(jar.set).not.toHaveBeenCalled()
  })
})

describe('guest and recovery boundaries', () => {
  it('queries only proven receipts, never the account history, after phone consent', async () => {
    payload.auth.mockResolvedValue({ user: null })
    const form = new FormData()
    form.set('phone', '13800000099')
    expect((await lookupOrders({}, form)).error).toBeTruthy()
    expect(provenOrders).not.toHaveBeenCalled()
    form.set('consent', 'on')
    provenOrders.mockResolvedValueOnce([])
    expect(await lookupOrders({}, form)).toEqual({ orders: [] })
    expect(provenOrders).toHaveBeenCalledWith(sandboxPhone)
    const order = {
      reference: crypto.randomUUID(), title: '预览', termDays: 30,
      amount: 990, status: 'paid', createdAt: new Date().toISOString(),
    }
    provenOrders.mockResolvedValueOnce([{ ...order, buyer: 17 }])
    expect(await lookupOrders({}, form)).toStrictEqual({ orders: [order] })
    expect(payload.find).not.toHaveBeenCalled()
    expect(jar.set).not.toHaveBeenCalled()
  })

  it('provisions only a reader without authenticating the guest', async () => {
    payload.find.mockResolvedValueOnce({ docs: [] })
    payload.create.mockResolvedValue(reader)
    expect(await resolveGuestBuyer(sandboxPhone)).toBe(reader.id)
    expect(payload.create.mock.calls[0][0].data).toMatchObject({ role: 'reader', email: reader.email })
    expect(payload.login).not.toHaveBeenCalled()
    expect(jar.set).not.toHaveBeenCalled()
    payload.find.mockResolvedValueOnce({ docs: [{ ...reader, disabled: true }] })
    await expect(resolveGuestBuyer(sandboxPhone)).rejects.toThrow()
  })

  it('requires both local flags, the test number and a fresh one-use challenge', async () => {
    vi.stubEnv('OKB_LOCAL', '0')
    await expect(requestSandboxCode(sandboxPhone)).rejects.toThrow()
    vi.stubEnv('OKB_LOCAL', '1')
    vi.stubEnv('OKB_SANDBOX', '0')
    await expect(requestSandboxCode(sandboxPhone)).rejects.toThrow()
    vi.stubEnv('OKB_SANDBOX', '1')
    await expect(requestSandboxCode('+8613800000003')).rejects.toThrow()
    expect(payload.forgotPassword).not.toHaveBeenCalled()
    const code = await requestSandboxCode(sandboxPhone)
    expect(code).toMatch(/^\d{6}$/)
    expect(await resetSandboxPassword(code, password)).toBe('new-session')
    await expect(resetSandboxPassword(code, password)).rejects.toThrow()
    expect(payload.resetPassword).toHaveBeenCalledOnce()
  })

  it('expires a challenge and rechecks current eligibility before reset', async () => {
    vi.useFakeTimers()
    const expired = await requestSandboxCode(sandboxPhone)
    vi.advanceTimersByTime(301000)
    await expect(resetSandboxPassword(expired, password)).rejects.toThrow()
    const code = await requestSandboxCode(sandboxPhone)
    payload.findByID.mockResolvedValueOnce({ ...reader, disabled: true })
    await expect(resetSandboxPassword(code, password)).rejects.toThrow()
    expect(payload.resetPassword).not.toHaveBeenCalled()
  })
})

describe('self-service profile', () => {
  it('only updates permitted fields on the viewer and returns a narrow response', async () => {
    expect((await PATCH(request({ role: 'admin' }))).status).toBe(400)
    expect((await PATCH(request({ username: 'login' }))).status).toBe(400)
    expect((await PATCH(request({ displayName: '甲' }, 'https://other.example'))).status).toBe(403)
    expect(payload.update).not.toHaveBeenCalled()
    payload.update.mockResolvedValue({ ...reader, displayName: '乙' })
    const response = await PATCH(request({ displayName: ' 乙 ' }))
    expect(payload.update).toHaveBeenCalledWith({ collection: 'users', id: reader.id, data: { displayName: '乙' } })
    expect(await response.json()).not.toHaveProperty('data.user.email')
    payload.auth.mockResolvedValueOnce({ user: null })
    expect((await GET(request({}))).status).toBe(401)
  })

  it('closes an email-only reader in place after password verification', async () => {
    const emailReader = { ...reader, email: 'new@example.org', phone: null }
    payload.auth.mockResolvedValue({ user: emailReader })
    payload.login.mockResolvedValue({ token: 'fixture', user: emailReader })
    payload.update.mockResolvedValue({ ...emailReader, disabled: true })
    expect((await DELETE(request({ password, confirm: true }))).status).toBe(200)
    expect(payload.login.mock.calls[0][0].data.email).toBe(emailReader.email)
    expect(payload.update.mock.calls[0][0]).toMatchObject({
      id: reader.id, data: { email: expect.stringMatching(/@deleted\.openknowbase\.invalid$/), disabled: true, sessions: [] },
    })
    expect(jar.delete).toHaveBeenCalledWith('app-token')
  })

  it('requires confirmation and reauthentication before anonymizing a reader in place', async () => {
    expect((await DELETE(request({ password }))).status).toBe(400)
    payload.auth.mockResolvedValueOnce({ user: { ...reader, role: 'creator' } })
    expect((await DELETE(request({ password, confirm: true }))).status).toBe(403)
    payload.login.mockRejectedValueOnce(new Error('rejected'))
    expect((await DELETE(request({ password, confirm: true }))).status).toBe(401)
    expect(payload.update).not.toHaveBeenCalled()
    expect(deleteAvatar).not.toHaveBeenCalled()
    payload.update.mockResolvedValue({ ...reader, disabled: true })
    expect((await DELETE(request({ password, confirm: true }))).status).toBe(200)
    expect(deleteAvatar).toHaveBeenCalledWith(`avatars/${reader.id}`)
    expect(payload.update.mock.calls[0][0]).toMatchObject({
      id: reader.id, data: { disabled: true, phone: null, username: null, bio: null, sessions: [] },
    })
    expect(jar.delete).toHaveBeenCalledWith('app-token')
  })
})
