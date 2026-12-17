import { statementPage, airwallexMode, cnyCents } from '@/packages/airwallex/statement'
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/payments/airwallex/webhook/route'
import {
  airwallexEnabled, cancelSession, createRefund, createSession,
  findRefund, findSession, getPaymentStatus, getRefund, getSession, verifyEvent,
} from '@/packages/airwallex'

const reference = 'a'.repeat(32)
const account = 'acct_test'
const secret = crypto.randomUUID()
const order = { reference, amount: 990, title: '试读与订阅' }
const session = {
  id: 'bco_abc', account_id: account, mode: 'PAYMENT', ui_mode: 'HOSTED', status: 'ACTIVE', currency: 'CNY',
  metadata: { reference, amount: '990' }, payment_intent_data: { merchant_order_id: reference },
  url: 'https://checkout.airwallex.com/pay?s=example',
}
const payment = { reference, amount: order.amount, paymentIntent: 'int_abc' }
const intent = { id: payment.paymentIntent, amount: 9.9, currency: 'CNY', merchant_order_id: reference, status: 'SUCCEEDED' }
const refund = { id: 'rfd_abc', request_id: `okb-refund-${reference}`, payment_intent_id: intent.id,
  metadata: { reference }, amount: 9.9, currency: 'CNY', status: 'RECEIVED' }
const send = vi.fn<typeof fetch>()
const token = crypto.randomUUID()
const sessions = '/api/v1/checkout/checkout_sessions'
const refunds = '/api/v1/pa/refunds'
const base = 'https://api.sandbox.airwallex.com'

function login() {
  return Response.json({ token, expires_at: new Date(Date.now() + 1800_000).toISOString() })
}

beforeEach(() => {
  vi.stubEnv('OKB_ENV', 'local')
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_SANDBOX', '0')
  vi.stubEnv('OKB_SITE_URL', 'http://localhost:3000')
  vi.stubEnv('AIRWALLEX_ENV', 'demo')
  vi.stubEnv('AIRWALLEX_CLIENT_ID', crypto.randomUUID())
  vi.stubEnv('AIRWALLEX_ACCOUNT_ID', account)
  vi.stubEnv('AIRWALLEX_API_KEY', crypto.randomUUID())
  vi.stubEnv('AIRWALLEX_WEBHOOK_SECRET', secret)
  send.mockReset().mockResolvedValueOnce(login())
  vi.stubGlobal('fetch', send)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

function sent(index: number, method: string, path: string) {
  const [url, init] = send.mock.calls[index]
  expect(url).toBe(base + path)
  expect(init).toMatchObject({ method, redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-api-version': '2026-08-21' } })
  expect(new Headers(init?.headers).has('x-api-key')).toBe(false)
  return init?.body && JSON.parse(String(init.body))
}

describe('Airwallex configuration and access tokens', () => {
  it.each(['OKB_SITE_URL', 'AIRWALLEX_CLIENT_ID', 'AIRWALLEX_ACCOUNT_ID', 'AIRWALLEX_API_KEY',
    'AIRWALLEX_ENV', 'AIRWALLEX_WEBHOOK_SECRET'])('requires explicit %s even in local mode', async name => {
    vi.stubEnv(name, '  ')
    expect(airwallexEnabled()).toBe(false)
    await expect(createSession(order)).rejects.toMatchObject({ code: 'disabled' })
    expect(send).not.toHaveBeenCalled()
  })

  it('isolates local, Worker, staging, production and sandbox', async () => {
    expect(airwallexMode()).toBe('demo')
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' })
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('OKB_ENV', 'staging')
    vi.stubEnv('OKB_SITE_URL', 'https://shop.example')
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('OKB_LOCAL', '0')
    expect(airwallexMode()).toBe('demo')
    vi.stubEnv('OKB_SANDBOX', '1')
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('OKB_SANDBOX', '0')
    vi.stubEnv('AIRWALLEX_ENV', 'prod')
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('OKB_ENV', 'production')
    expect(airwallexMode()).toBe('prod')
    send.mockResolvedValueOnce(Response.json(session))
    await createSession(order)
    expect(send.mock.calls.map(call => call[0])).toEqual(['https://api.airwallex.com/api/v1/authentication/login',
      'https://api.airwallex.com' + sessions + '/create'])
    vi.stubEnv('AIRWALLEX_ENV', 'demo')
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('AIRWALLEX_ENV', 'prod')
    vi.stubEnv('OKB_SITE_URL', 'http://shop.example')
    expect(airwallexEnabled()).toBe(false)
    vi.stubEnv('OKB_ENV', undefined)
    expect(airwallexEnabled()).toBe(false)
  })

  it('scopes login to the merchant, reuses unexpired tokens and refreshes after expiry or rotation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    send.mockResolvedValueOnce(Response.json(session)).mockResolvedValueOnce(Response.json(session))
    await createSession(order)
    await getSession(session.id)
    expect(send).toHaveBeenCalledTimes(3)
    expect(send.mock.calls[0]).toMatchObject([base + '/api/v1/authentication/login', {
      method: 'POST', redirect: 'error', cache: 'no-store', headers: {
        'x-api-key': process.env.AIRWALLEX_API_KEY, 'x-client-id': process.env.AIRWALLEX_CLIENT_ID, 'x-login-as': account,
      },
    }])
    vi.setSystemTime(Date.now() + 1800_000)
    send.mockResolvedValueOnce(login()).mockResolvedValueOnce(Response.json(session))
    await getSession(session.id)
    vi.stubEnv('AIRWALLEX_API_KEY', crypto.randomUUID())
    send.mockResolvedValueOnce(login()).mockResolvedValueOnce(Response.json(session))
    await getSession(session.id)
    expect(send).toHaveBeenCalledTimes(7)
  })
})

describe('Hosted checkout and full original-payment refunds', () => {
  it('binds the merchant order and stable request ID, converts fen to yuan and fixes both return URLs', async () => {
    send.mockImplementation(async () => Response.json(session))
    await expect(createSession(order)).resolves.toEqual({ id: session.id, url: session.url })
    await createSession(order)
    const first = sent(1, 'POST', sessions + '/create')
    const url = `http://localhost:3000/payment/qr?reference=${reference}`
    expect(first).toMatchObject({ mode: 'PAYMENT', ui_mode: 'HOSTED', account_id: account, currency: 'CNY',
      request_id: 'okb-checkout-' + reference, success_url: url, back_url: url, metadata: { reference, amount: '990' },
      payment_intent_data: { merchant_order_id: reference }, line_items: [{ quantity: 1, price: {
        currency: 'CNY', pricing_model: 'PER_UNIT', unit_amount: 9.9, product: { name: order.title },
      } }] })
    expect(sent(2, 'POST', sessions + '/create')).toEqual(first)
    expect(cnyCents(0.29)).toBe(29)
    expect(cnyCents(9.99)).toBe(999)
    for (const value of [0.001, 9.901, '9.90', NaN, Number.MAX_SAFE_INTEGER]) expect(() => cnyCents(value)).toThrow()
  })

  it('retrieves a new session state and verifies cancellation of the requested session', async () => {
    send.mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ ...session, status: 'COMPLETED', payment_intent_id: intent.id }))
      .mockResolvedValueOnce(Response.json({ ...session, status: 'CANCELLED' }))
      .mockResolvedValueOnce(Response.json(session))
    expect((await getSession(session.id)).paymentIntent).toBeNull()
    expect(await getSession(session.id)).toMatchObject({ paymentIntent: intent.id, amount: 990, status: 'COMPLETED', url: null })
    sent(2, 'GET', `${sessions}/${session.id}`)
    await cancelSession(session.id)
    sent(3, 'POST', `${sessions}/${session.id}/cancel`)
    await expect(cancelSession(session.id)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('searches all pages in the original time range and refuses ambiguous matches', async () => {
    const started = new Date().toISOString()
    send.mockResolvedValueOnce(Response.json({ items: [], page_after: 'cursor' }))
      .mockResolvedValueOnce(Response.json({ items: [session], page_after: null }))
      .mockResolvedValueOnce(Response.json({ items: [session, session] }))
    expect(await findSession(reference, started)).toBe(session.id)
    const query = new URL(String(send.mock.calls[2][0])).searchParams
    expect(query.get('account_id')).toBe(account)
    expect(query.get('page')).toBe('cursor')
    expect(Date.parse(query.get('from_created_at')!)).toBe(Date.parse(started) - 300_000)
    await expect(findSession(reference, started)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('uses a separate stable refund request ID and retrieves the original refund', async () => {
    send.mockResolvedValueOnce(Response.json(session)).mockResolvedValueOnce(Response.json(refund))
      .mockResolvedValueOnce(Response.json(refund)).mockResolvedValueOnce(Response.json({ ...refund, status: 'SETTLED' }))
    await createSession(order)
    expect(await createRefund(payment)).toEqual({ ...payment, currency: 'CNY', id: refund.id, status: 'RECEIVED' })
    await createRefund(payment)
    const first = sent(2, 'POST', refunds + '/create')
    expect(first.request_id).not.toBe(sent(1, 'POST', sessions + '/create').request_id)
    expect(first).toMatchObject({ request_id: refund.request_id, payment_intent_id: intent.id, amount: 9.9, metadata: { reference } })
    expect(sent(3, 'POST', refunds + '/create')).toEqual(first)
    expect(await getRefund(refund.id)).toMatchObject({ ...payment, status: 'SETTLED' })
    sent(4, 'GET', `${refunds}/${refund.id}`)
  })

  it('rejects mismatched orders, modes, merchants, states, amounts and hosted destinations', async () => {
    for (const change of [{ id: 'cs_abc' }, { account_id: 'acct_other' }, { payment_intent_data: {} }, { currency: 'USD' },
      { metadata: { reference, amount: '1' } }, { mode: 'SETUP' }, { ui_mode: 'ELEMENTS' }, { status: 'unknown' },
      { status: 'COMPLETED' }, { status: 'EXPIRED', payment_intent_id: intent.id },
      { url: 'https://checkout.airwallex.com.example/pay?s=x' }, { url: 'https://bad@checkout.airwallex.com/pay?s=x' },
      { url: 'http://checkout.airwallex.com/pay?s=x' }, { url: 'https://checkout.airwallex.com/pay' }]) {
      send.mockResolvedValueOnce(Response.json({ ...session, ...change }))
      await expect(createSession(order)).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })

  it('checks actual payment details independently of the checkout status', async () => {
    send.mockResolvedValueOnce(Response.json(intent))
    expect(await getPaymentStatus(payment)).toBe('SUCCEEDED')
    sent(1, 'GET', '/api/v1/pa/payment_intents/' + intent.id)
    for (const change of [{ id: 'int_other' }, { merchant_order_id: 'other' }, { amount: 1 }, { currency: 'USD' },
      { status: 'unknown' }, { captured_amount: 1 }, { amount: 9.901 }]) {
      send.mockResolvedValueOnce(Response.json({ ...intent, ...change }))
      await expect(getPaymentStatus(payment)).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })

  it('looks up only the original full refund and stops on ambiguous results', async () => {
    const empty = { items: [], has_more: false }
    send.mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json({ ...empty, items: [refund] }))
    expect(await findRefund(payment)).toBeNull()
    sent(1, 'GET', refunds + '?payment_intent_id=' + intent.id + '&page_size=2')
    expect(await findRefund(payment)).toMatchObject({ id: refund.id, ...payment })
    for (const change of [{ has_more: true }, { items: [refund, refund] }, { items: [{ ...refund, amount: 1 }] },
      { items: [{ ...refund, metadata: {} }] }, { items: [{ ...refund, request_id: 'other' }] }]) {
      send.mockResolvedValueOnce(Response.json({ ...empty, ...change }))
      await expect(findRefund(payment)).rejects.toMatchObject({ code: 'invalid_response' })
    }
    for (const change of [{ currency: 'USD' }, { status: 'unknown' }, { payment_intent_id: 'int_other' }]) {
      send.mockResolvedValueOnce(Response.json({ ...refund, ...change }))
      await expect(createRefund(payment)).rejects.toMatchObject({ code: 'invalid_response' })
    }
    send.mockResolvedValueOnce(Response.json(refund))
    await expect(getRefund('rfd_other')).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('rejects malformed paths and invalid amounts before sending', async () => {
    await expect(statementPage('https://example.test', new URLSearchParams())).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(getSession('bco_../refunds')).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(createSession({ ...order, amount: 1.2 })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(createRefund({ ...payment, amount: 0 })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(send).not.toHaveBeenCalled()
  })

  it('bounds time, strips upstream errors and keeps uncertain results recoverable', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    send.mockRejectedValueOnce(new Error('sensitive details'))
      .mockResolvedValueOnce(new Response('sensitive details', { status: 400 }))
      .mockResolvedValueOnce(Response.json({ code: 'duplicate_request' }, { status: 400 }))
      .mockResolvedValueOnce(new Response('sensitive details', { status: 500 }))
    for (const code of ['unknown', 'rejected', 'unknown', 'unknown']) {
      await expect(createSession(order)).rejects.toMatchObject({ code, message: `Airwallex ${code}` })
    }
    expect(timeout).toHaveBeenCalledWith(10_000)
  })
})

const event = { id: 'evt_123', name: 'checkout_session.completed', account_id: account, data: { object: session } }
const raw = JSON.stringify(event, null, 2)
const bytes = (body: string) => new TextEncoder().encode(body)
function signed(body: string, offset = 0) {
  const timestamp = String(Date.now() + offset)
  const digest = createHmac('sha256', secret).update(timestamp + body).digest('hex')
  return [timestamp, digest] as const
}

describe('Airwallex webhook verification', () => {
  it('uses the exact signed bytes before decoding any JSON', async () => {
    expect(await verifyEvent(bytes(raw), ...signed(raw))).toEqual({
      id: event.id, type: event.name, objectId: session.id, reference,
    })
    await expect(verifyEvent(bytes(JSON.stringify(event)), ...signed(raw))).rejects.toMatchObject({ code: 'invalid_event' })
    expect(send).not.toHaveBeenCalled()
  })

  it('reads intent merchant order IDs, refund metadata and unrelated events separately', async () => {
    for (const [name, object, expected] of [
      ['refund.accepted', refund, reference], ['refund.failed', { ...refund, metadata: {} }, null],
      ['payment_intent.succeeded', intent, reference], ['customer.created', { id: '' }, null],
    ] as const) {
      const body = JSON.stringify({ ...event, name, data: { object } })
      expect(await verifyEvent(bytes(body), ...signed(body))).toEqual({
        id: event.id, type: name, objectId: object.id, reference: expected,
      })
    }
  })

  it('rejects stale, future, malformed or missing signatures and wrong merchants or object types', async () => {
    for (const [time, signature] of [signed(raw, -301000), signed(raw, 310000), [String(Date.now()), ''],
      [String(Date.now()), '0'.repeat(64)], ['', signed(raw)[1]]]) {
      await expect(verifyEvent(bytes(raw), time, signature)).rejects.toMatchObject({ code: 'invalid_event' })
    }
    for (const body of ['{', JSON.stringify({ ...event, account_id: 'acct_other' }),
      JSON.stringify({ ...event, data: { object: { ...session, account_id: 'acct_other' } } }),
      JSON.stringify({ ...event, data: { object: refund } })]) {
      await expect(verifyEvent(bytes(body), ...signed(body))).rejects.toMatchObject({ code: 'invalid_event' })
    }
  })

  it('limits webhook bytes even when the sender omits Content-Length', async () => {
    const body = new Uint8Array(1024 * 1024 + 1)
    const response = await POST(new Request('https://shop.example/api/payments/airwallex/webhook', { method: 'POST', body }))
    expect(response.status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })
})
