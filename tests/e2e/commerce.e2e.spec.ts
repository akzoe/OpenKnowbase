import * as fc from 'fast-check'
import { randomInt } from 'node:crypto'
import { expect, type Locator, type Page } from '@playwright/test'
import { confirmAction } from '../helpers/confirm'
import { city, expectLocked, openCity, openMemberNote } from '../helpers/catalog'
import { login, test } from '../helpers/login'

async function checkOrderColors(main: Locator, label: string, action: Locator) {
  const page = main.page()
  const step = main.getByRole('list', { name: 'Subscription progress' }).locator('[aria-current="step"]')
  await expect(step).toHaveText(label)
  await expect(action).toBeVisible()
  await page.mouse.move(0, 0)
  const colors = await main.evaluate((element) => {
    const probe = document.createElement('span')
    probe.style.cssText = 'display:none;color:var(--foreground-primary);background-color:var(--brand-8);border-color:var(--foreground-invert)'
    // Make unresolved text colors observable even when the page inherits the expected ink.
    const parent = document.createElement('span')
    parent.style.color = 'transparent'
    parent.appendChild(probe)
    element.appendChild(parent)
    const { color: ink, backgroundColor: tint, borderTopColor: text } = getComputedStyle(probe)
    parent.remove()
    return { ink, tint, text }
  })
  expect(colors.ink, 'checkout probe inherited transparent ink').not.toBe('rgba(0, 0, 0, 0)')
  expect(colors.tint, 'checkout probe has transparent tint').not.toBe('rgba(0, 0, 0, 0)')
  expect(colors.ink).not.toBe(colors.tint)
  await expect(step).toHaveCSS('background-color', colors.tint)
  await expect(action, 'checkout button lost default background').toHaveCSS('background-color', colors.ink)

  expect(colors.text).not.toBe(colors.ink)
  await expect(action).toHaveCSS('color', colors.text)
}

test('[L18][L23] checkout action and current step retain distinct colors in both themes', async ({ page }) => {
  await openMemberNote(page)
  await page.getByRole('link', { name: 'Subscribe', exact: true }).click()
  const main = page.getByRole('main')
  const action = main.getByRole('button', { name: 'Place order', exact: true })
  await expect(action).toBeVisible()
  await fc.assert(fc.asyncProperty(
    fc.integer({ min: 320, max: 1280 }),
    fc.constantFrom('dark' as const, 'light' as const),
    async (width, colorScheme) => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await checkOrderColors(main, '01 Confirm order', action)
    },
  ), { numRuns: 8, examples: [[320, 'light'], [375, 'dark'], [1280, 'light']] })
})

async function checkOrderStep(main: Locator, label: string, action: Locator) {
  await checkOrderColors(main, label, action)
  const page = main.page()
  const viewport = page.viewportSize()!
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ ...viewport, width })
    const overflow = await main.evaluate((element) => {
      const items = element.querySelectorAll('ol, li, .btn, strong, p')
      return [element, ...items].filter((item) => item.scrollWidth > item.clientWidth + 1)
        .map((item) => item.tagName)
    })
    expect.soft(overflow, `${label} ${width}px`).toEqual([])
  }
  await page.setViewportSize(viewport)
}

async function submitOrder(page: Page, days: 30 | 365, phone?: string) {
  await page.getByRole('link', { name: 'Subscribe', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confirm order' })).toBeVisible()
  const main = page.getByRole('main')
  await expect(main).toContainText(city.title)
  if (phone) await main.locator('input[name="phone"]').fill(phone)
  await main.getByRole('radio', { name: new RegExp(`${days}\\s*days`) }).check()
  const consent = main.getByRole('checkbox')
  await expect(consent).not.toBeChecked()
  await consent.check()
  const submit = main.getByRole('button', { name: 'Place order' })
  await checkOrderStep(main, '01 Confirm order', submit)
  await submit.click()
  await expect(page).toHaveURL(
    (url) => url.pathname === '/payment/qr' && !!url.searchParams.get('order'),
  )
  await expect(main).toContainText(days === 30 ? '19.90' : '129')
  return new URL(page.url()).searchParams.get('order')!
}

async function payAndRead(page: Page, reference: string, path: string, signedIn: boolean) {
  const main = page.getByRole('main')
  const pay = main.getByRole('button', { name: /Confirm demo payment/ })
  await checkOrderStep(main, '02 Payment', pay)
  await pay.click()
  await expect(page).toHaveURL(
    (url) => url.pathname === '/payment/success' && url.searchParams.get('order') === reference,
  )
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible()
  const read = main.getByRole('link', { name: 'Start reading' })
  await checkOrderStep(main, '03 Complete', read)
  // The signed-in reader's recent reading entry is written after hydration.
  const opening = signedIn && page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === path,
  )
  await read.click()
  if (opening) expect((await opening).ok()).toBe(true)
  await expect(page).toHaveURL((url) => url.pathname === path)
  await expect(page.getByRole('main')).toContainText(city.memberBody)
  const content = await page.request.get(`/api/knowledge-notes/${path.split('/').pop()}`)
  expect(content.status()).toBe(200)
  const { note } = await content.json()
  expect(note.deliveryKind).toBe('full')
  expect(note.content).toContain(city.memberBody)
}

async function refund(admin: Page, reference: string) {
  await admin.goto(`/admin/orders?q=${reference}`)
  const order = admin.getByRole('article').filter({ hasText: reference })
  await order.getByText('全额退款', { exact: true }).click()
  await order.getByLabel(/退款原因/).fill('沙盒验收，核对退款后的阅读权限。')
  await order.getByRole('button', { name: '确认退款' }).click()
  await confirmAction(admin, '确定退款')
  await expect(admin.getByRole('main').getByRole('status')).toContainText('操作成功')
  await expect(order).toContainText('已退款')
  await admin.goto(`/admin/content-review?view=audit&q=${reference}`)
  await expect(admin.getByRole('article').filter({ hasText: '全额退款' })).toContainText(
    '沙盒验收，核对退款后的阅读权限。',
  )
}

async function expectReadingAction(page: Page, name: string, path: string) {
  const action = page.locator('#purchase').getByRole('link', { name })
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(action).toBeVisible()
    await expect(action).toHaveAttribute('href', path)
  }
}

test('读者支付后可继续阅读，管理员退款后我的知识库和笔记页同步收回阅读权限', async ({ page, adminPage }) => {
  await login(page, 'reader')
  const path = await openMemberNote(page)
  await expectLocked(page)
  const reference = await submitOrder(page, 30)
  const book = page.getByRole('article').filter({ hasText: city.title })
  const order = page.getByRole('article').filter({ hasText: reference })
  try {
    await payAndRead(page, reference, path, true)
    await page.goto('/account/library')
    await book.getByRole('link', { name: 'View contents' }).click()
    await expectReadingAction(page, 'Continue reading', path)
    await openCity(page)
    await expectReadingAction(page, 'Start reading', path)
    await page.goto('/account/library')
    await book.getByRole('link', { name: /Continue reading/ }).click()
    await expect(page).toHaveURL((url) => url.pathname === path)
    await expect(page.getByRole('main')).toContainText(city.memberBody)
    await page.goto('/account/orders')
    await expect(order).toContainText('Paid')
    await expect(order).toContainText(city.title)
  } finally {
    // Even if a post-payment assertion fails, leave the shared reader ready for a new run.
    await refund(adminPage, reference)
  }
  await page.goto('/account/orders')
  await expect(order).toContainText('Refunded')
  await page.goto('/account/library')
  await expect(book).toContainText('Inactive')
  await expect(book.getByRole('link', { name: /Continue reading|Start reading/ })).toHaveCount(0)
  await page.goto(path)
  await expectLocked(page)
})

test('游客凭订单阅读，不能进入账户，退款后阅读凭证失效', async ({ page, adminPage }) => {
  const path = await openMemberNote(page)
  const phone = `139${randomInt(10000000, 100000000)}`
  const reference = await submitOrder(page, 365, phone)
  try {
    await payAndRead(page, reference, path, false)
    await page.goto('/orders/lookup')
    const lookup = page.getByRole('main')
    await lookup.locator('input[name="phone"]').fill(phone)
    await lookup.getByRole('checkbox').check()
    await lookup.getByRole('button', { name: 'Find orders', exact: true }).click()
    await expect(lookup).toContainText(reference)
    await expect(lookup).toContainText(city.title)
    await page.goto('/account/library')
    await expect(page).toHaveURL((url) => url.pathname === '/login')
    for (const endpoint of ['/api/orders', '/api/v1/account/me']) {
      expect((await page.request.get(endpoint)).status(), endpoint).toBe(401)
    }
    await page.goto(path)
    await expect(page.getByRole('main')).toContainText(city.memberBody)
  } finally {
    await refund(adminPage, reference)
  }
  await page.goto(path)
  await expectLocked(page)
})

test('未支付订单可在订单中心取消，全程不授予阅读权限', async ({ page }) => {
  await login(page, 'reader')
  const path = await openMemberNote(page)
  const reference = await submitOrder(page, 30)
  await page.goto(path)
  await expectLocked(page)
  await page.goto('/account/orders')
  const order = page.getByRole('article').filter({ hasText: reference })
  await expect(order).toContainText('Awaiting payment')
  await order.getByRole('button', { name: 'Cancel order' }).click()
  await confirmAction(page, 'Confirm cancellation')
  await expect(order).toContainText('Canceled')
  await expect(order.getByRole('link', { name: 'Continue payment' })).toHaveCount(0)
  await page.goto(path)
  await expectLocked(page)
})
