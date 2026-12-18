import * as fc from 'fast-check'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CheckoutPage from '@/app/(frontend)/checkout/[knowledgeBaseId]/page'
import PaymentPage from '@/app/(frontend)/payment/qr/page'
import SuccessPage from '@/app/(frontend)/payment/success/page'
import { POST as checkout } from '@/app/(frontend)/api/knowledge-base-products/checkout/route'
import * as intent from '@/app/(frontend)/api/knowledge-base-products/orders/payment-intent/route'
import { GET as status } from '@/app/(frontend)/api/payments/status/route'

const mocks = vi.hoisted(() => ({
  viewer: vi.fn(), buyerReceipt: vi.fn(), airwallexEnabled: vi.fn(), createOrder: vi.fn(),
  startCheckout: vi.fn(), syncBuyerPayment: vi.fn(), set: vi.fn(), get: vi.fn(),
}))
vi.mock(import('react-dom'), async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, useFormStatus: vi.fn(original.useFormStatus) }
})
vi.mock('@/packages/identity/session', () => ({ viewer: mocks.viewer }))
vi.mock('@/packages/payments/orders', () => ({
  buyerReceipt: mocks.buyerReceipt, createOrder: mocks.createOrder, sandboxEnabled: () => !mocks.airwallexEnabled(),
  checkoutOffer: async () => ({ versionId: 12, title: '读书', price30: 990, price365: 6800 }),
  OrderError: class extends Error {},
}))
vi.mock('@/packages/reading/catalog', () => ({ listNotes: async () => [{ id: 18 }] }))
vi.mock('@/packages/payments/process', () => mocks)
vi.mock('@/packages/airwallex', () => ({ airwallexEnabled: mocks.airwallexEnabled }))
vi.mock('next/headers', () => ({ cookies: async () => ({ set: mocks.set, get: mocks.get }) }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect ${url}`) } }))

const origin = 'https://preview.example'
const reference = 'a'.repeat(32)
const airwallexUrl = 'https://checkout.airwallex.com/pay?s=example'
const pending = { reference, baseId: 7, title: '读书', amount: 990, termDays: 30, status: 'pending', provider: 'airwallex' }
const paid = { ...pending, status: 'paid', startsAt: '2025-01-01', endsAt: '2099-01-01' }
const page = { searchParams: Promise.resolve({ reference }) }
const checkoutPage = () => CheckoutPage({
  params: Promise.resolve({ knowledgeBaseId: '7' }),
  searchParams: Promise.resolve({ termDays: '365', returnTo: '/kb-note/18' }),
})

function expectAction(html: string, label: string, className: 'btn' | 'btn secondary') {
  const actions = [...html.matchAll(/<(?:a|button)\b[^>]*\bclass="([^"]*)"[^>]*>([^<]*)<\//g)]
  expect(actions.filter(([, , text]) => text.trim() === label).map(([, classes]) => classes), label).toEqual([className])
}

function submitOrder(element: ReactElement<{ children: ReactNode }>) {
  const form = Children.toArray(element.props.children).find(child => isValidElement(child) && child.type === 'form')
  if (!isValidElement<{ action: (data: FormData) => Promise<void> }>(form)) throw new Error('找不到结账表单')
  const data = new FormData()
  data.set('termDays', '365')
  data.set('consent', 'yes')
  return form.props.action(data)
}

function post(data: unknown, source = origin) {
  return new Request(origin, { method: 'POST', body: JSON.stringify(data),
    headers: { origin: source, 'content-type': 'application/json' } })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', origin)
  mocks.viewer.mockResolvedValue({ id: 4, displayName: '读者' })
  mocks.airwallexEnabled.mockReturnValue(true)
  mocks.buyerReceipt.mockResolvedValue(pending)
  mocks.startCheckout.mockResolvedValue(airwallexUrl)
  mocks.createOrder.mockResolvedValue(reference)
})
afterEach(() => { vi.unstubAllEnvs() })

describe('checkout and Airwallex returns', () => {
  it('preserves the selected term and note for login or registration, with guest checkout only in the sandbox', async () => {
    mocks.viewer.mockResolvedValue(null)
    const html = renderToStaticMarkup(await checkoutPage())
    const target = encodeURIComponent('/checkout/7?termDays=365&returnTo=%2Fkb-note%2F18')
    expect(html).toContain(`/login?returnTo=${target}`)
    expect(html).toContain(`/login?mode=register&amp;returnTo=${target}`)
    expectAction(html, 'Register', 'btn')
    expectAction(html, 'Sign in', 'btn secondary')
    expect(html).not.toContain('<form')
    mocks.airwallexEnabled.mockReturnValue(false)
    const sandbox = renderToStaticMarkup(await checkoutPage())
    expect(sandbox).toContain('name="phone"')
    expectAction(sandbox, 'Place order', 'btn')
    expect(mocks.createOrder).not.toHaveBeenCalled()
  })

  it('opens Airwallex only on submission and restores the purchased note after the external return', async () => {
    const form = await checkoutPage()
    expectAction(renderToStaticMarkup(form), 'Place order and pay with Airwallex', 'btn')
    expect(mocks.startCheckout).not.toHaveBeenCalled()
    await expect(submitOrder(form)).rejects.toThrow(`redirect ${airwallexUrl}`)
    const order = mocks.createOrder.mock.calls[0][0]
    expect(order).toMatchObject({ buyerId: 4, versionId: 12, termDays: 365 })
    expect(mocks.startCheckout).toHaveBeenCalledWith(order.reference)
    expect(mocks.set).toHaveBeenCalledWith(`okb-note-${order.reference}`, '/kb-note/18',
      expect.objectContaining({ httpOnly: true, path: '/payment/success', sameSite: 'lax' }))
    mocks.get.mockReturnValue({ value: '/kb-note/18' })
    mocks.buyerReceipt.mockResolvedValue({ ...paid, reference: order.reference })
    const html = renderToStaticMarkup(await SuccessPage({ searchParams: Promise.resolve({ order: order.reference }) }))
    expectAction(html, 'Start reading', 'btn')
    expectAction(html, 'My library', 'btn secondary')
    expect(html).toContain('href="/kb-note/18"')
    expect(html).not.toContain('No charge made')
    expect(mocks.get).toHaveBeenCalledWith(`okb-note-${order.reference}`)
    mocks.get.mockReturnValue({ value: '/kb-note/19' })
    expect(renderToStaticMarkup(await SuccessPage(page))).toContain('href="/kb-profile/7"')
  })

  it('sends an expired login back to checkout without placing an order', async () => {
    const form = await checkoutPage()
    mocks.viewer.mockResolvedValue(null)
    await expect(submitOrder(form)).rejects.toThrow('redirect /login?returnTo=%2Fcheckout%2F7')
    expect(mocks.createOrder).not.toHaveBeenCalled()
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('rechecks a stale form and skips Airwallex when the buyer has already paid', async () => {
    const form = await checkoutPage()
    mocks.buyerReceipt.mockResolvedValueOnce(pending).mockResolvedValue(paid)
    await expect(submitOrder(form)).rejects.toThrow('redirect /payment/success?order=')
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('retains the same order when starting Airwallex fails and never leaks the channel error', async () => {
    mocks.startCheckout.mockRejectedValue(new Error('private'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const action = submitOrder(await checkoutPage())
    await expect(action).rejects.toThrow(/^redirect \/payment\/qr\?order=[a-f0-9]{32}&returnTo=%2Fkb-note%2F18&error=payment$/)
    const logged = log.mock.calls.slice()
    log.mockRestore()
    expect(mocks.createOrder).toHaveBeenCalledTimes(1)
    expect(logged).toEqual([['transaction.failed', {
      operation: 'start', reference: mocks.createOrder.mock.calls[0][0].reference,
    }]])
  })

  it('rechecks only a pending buyer receipt, then follows the stored grant without initiating payment', async () => {
    mocks.buyerReceipt.mockResolvedValueOnce(pending).mockResolvedValue(paid)
    await expect(PaymentPage(page)).rejects.toThrow(`redirect /payment/success?order=${reference}`)
    await expect(PaymentPage({ searchParams: Promise.resolve({ order: reference }) })).rejects.toThrow('redirect /payment/success')
    expect(mocks.syncBuyerPayment).toHaveBeenCalledExactlyOnceWith(reference)
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('hides payment and cancel actions when the completed session cannot be paid again', async () => {
    mocks.syncBuyerPayment.mockResolvedValue({ outcome: 'deferred', payable: false })
    const html = renderToStaticMarkup(await PaymentPage(page))
    expect(html).not.toContain('Pay with Airwallex')
    expect(html).not.toContain('aria-label="Airwallex payment"')
    expect(html).not.toContain('Cancel order')
    expect(html).toContain('Do not pay twice')
    mocks.syncBuyerPayment.mockResolvedValue({ outcome: 'manual', payable: false })
    expect(renderToStaticMarkup(await PaymentPage(page))).not.toContain('Pay with Airwallex')
    mocks.syncBuyerPayment.mockResolvedValue({ outcome: 'deferred', payable: true })
    expect(renderToStaticMarkup(await PaymentPage(page))).toContain('Pay with Airwallex')
  })

  it('keeps old Stripe receipts readable without starting a new charge, cancellation or sandbox payment', async () => {
    mocks.buyerReceipt.mockResolvedValue({ ...pending, provider: 'stripe' })
    const html = renderToStaticMarkup(await PaymentPage(page))
    expect(html).toContain('Contact support about a legacy order')
    expect(html).not.toContain('Cancel order')
    expect(html).not.toContain('Demo payment')
    expect(mocks.syncBuyerPayment).not.toHaveBeenCalled()
    expect(mocks.startCheckout).not.toHaveBeenCalled()
    mocks.buyerReceipt.mockResolvedValue({ ...paid, provider: 'stripe' })
    expect(renderToStaticMarkup(await SuccessPage(page))).toContain('Legacy Stripe payment')
  })

  it('disables the order action and shows progress during submission', async () => {
    const form = await checkoutPage()
    vi.mocked(useFormStatus).mockReturnValueOnce({
      pending: true, data: new FormData(), method: 'post', action: '',
    })
    const html = renderToStaticMarkup(form)
    expectAction(html, 'Processing…', 'btn')
    expect(html).toMatch(/<button\b[^>]*\bdisabled[^>]*>Processing…<\/button>/)
  })

  it.each(['cancelled', 'refunded'])('returns to the knowledge base for a %s order', async (status) => {
    mocks.buyerReceipt.mockResolvedValue({ ...pending, status })
    const html = renderToStaticMarkup(await PaymentPage(page))
    expectAction(html, 'Back to knowledge base', 'btn')
    expectAction(html, 'Find orders', 'btn secondary')
    expect(html).not.toMatch(/<form|Subscription progress/)
  })

  it('[L18] only the payable action uses the default button across amounts and providers', async () => {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom('airwallex', 'sandbox'),
      fc.integer({ min: 1, max: 9999999 }),
      fc.constantFrom(30, 365),
      fc.constantFrom(undefined, 'payment', 'cancel'),
      async (provider, amount, termDays, error) => {
        const live = provider === 'airwallex'
        mocks.airwallexEnabled.mockReturnValue(live)
        mocks.buyerReceipt.mockResolvedValue({ ...pending, amount, provider, termDays })
        const html = renderToStaticMarkup(await PaymentPage({ searchParams: Promise.resolve({ reference, error }) }))
        const price = Math.floor(amount / 100) + '.' + String(amount % 100).padStart(2, '0')
        expectAction(html, (live ? 'Pay with Airwallex' : 'Confirm demo payment') + ' ¥' + price, 'btn')
        expectAction(html, 'Cancel order', 'btn secondary')
        if (live) expectAction(html, 'Check again', 'btn secondary')
        expect(html.match(/class="btn"/g)).toHaveLength(1)
        expect(html.match(/aria-current="step"/g)).toHaveLength(1)
      },
    ), { numRuns: 32 })
  })

  it('keeps payment as the main action while the order is pending', async () => {
    const html = renderToStaticMarkup(await PaymentPage(page))
    expectAction(html, 'Pay with Airwallex ¥9.90', 'btn')
    expectAction(html, 'Check again', 'btn secondary')
    expectAction(html, 'Cancel order', 'btn secondary')
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('never offers another payment when the channel is unreachable or the grant is missing', async () => {
    mocks.syncBuyerPayment.mockRejectedValue(new Error('private'))
    const html = renderToStaticMarkup(await PaymentPage(page))
    expectAction(html, 'Check again', 'btn secondary')
    expect(html).not.toMatch(/private|<form|Payment successful/)
    expect((await status(new Request(`${origin}?reference=${reference}`))).status).toBe(503)
    mocks.buyerReceipt.mockResolvedValue({ ...paid, endsAt: null })
    const missingGrant = renderToStaticMarkup(await PaymentPage(page))
    expect(missingGrant).not.toMatch(/Payment successful|<form|Subscription progress/)
    expectAction(missingGrant, 'Check again', 'btn')
    expectAction(missingGrant, 'Find orders', 'btn secondary')
    expect((await status(new Request(`${origin}?order=${reference}`))).status).toBe(503)
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('requires a buyer receipt and rejects ambiguous references without a channel call', async () => {
    mocks.buyerReceipt.mockResolvedValue(null)
    expect((await status(new Request(`${origin}?order=x&reference=y`))).status).toBe(400)
    expect(mocks.buyerReceipt).not.toHaveBeenCalled()
    expect((await status(new Request(`${origin}?order_number=${reference}`))).status).toBe(401)
    const html = renderToStaticMarkup(await PaymentPage(page))
    expect(html).not.toContain('读书')
    expect(html).not.toContain('href="/login?')
    expectAction(html, 'Find orders', 'btn')
    mocks.viewer.mockResolvedValue(null)
    const guest = renderToStaticMarkup(await PaymentPage(page))
    expect(guest).toContain('href="/login?returnTo=%2Fpayment%2Fqr')
    expectAction(guest, 'Sign in', 'btn')
    expectAction(guest, 'Find orders', 'btn secondary')
    expect(mocks.syncBuyerPayment).not.toHaveBeenCalled()
    expect(mocks.startCheckout).not.toHaveBeenCalled()
  })

  it('uses the local checkout provider and restricts session creation to same-origin buyer requests', async () => {
    const data = { knowledgeBaseId: 7, versionId: 12, termDays: 30, acceptedTerms: true }
    expect((await checkout(post({ ...data, provider: 'sandbox' }))).status).toBe(400)
    expect((await intent.POST(post({ orderNumber: reference }, 'https://other.example'))).status).toBe(403)
    mocks.viewer.mockResolvedValueOnce(null)
    expect((await intent.POST(post({ orderNumber: reference }))).status).toBe(401)
    expect(intent.GET().status).toBe(410)
    expect((await status(new Request(origin))).status).toBe(410)
    expect(mocks.startCheckout).not.toHaveBeenCalled()
    const response = await checkout(post({ ...data, provider: 'airwallex' }))
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ ok: true, checkout: { provider: 'airwallex', orderNumber: reference }, paymentUrl: airwallexUrl })
    mocks.buyerReceipt.mockResolvedValue(paid)
    const retry = await intent.POST(post({ orderNumber: reference }))
    expect(await retry.json()).toMatchObject({ paymentUrl: `/payment/success?order=${reference}` })
    expect(mocks.startCheckout).toHaveBeenCalledTimes(1)
  })
})
