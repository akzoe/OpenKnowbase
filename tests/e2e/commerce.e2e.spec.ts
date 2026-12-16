import { randomInt } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { city, expectLocked, openMemberNote } from '../helpers/catalog'
import { login, test } from '../helpers/login'

async function submitOrder(page: Page, days: 30 | 365, phone?: string) {
  await page.getByRole('link', { name: '订阅知识库', exact: true }).click()
  await expect(page.getByRole('heading', { name: '确认订单' })).toBeVisible()
  const main = page.getByRole('main')
  await expect(main).toContainText(city.title)
  if (phone) await main.locator('input[name="phone"]').fill(phone)
  await main.getByRole('radio', { name: new RegExp(`${days}\\s*天`) }).check()
  const consent = main.getByRole('checkbox')
  await expect(consent).not.toBeChecked()
  await consent.check()
  await main.getByRole('button', { name: '提交订单' }).click()
  await expect(page).toHaveURL(
    (url) => url.pathname === '/payment/qr' && !!url.searchParams.get('order'),
  )
  await expect(main).toContainText(days === 30 ? '19.90' : '129')
  return new URL(page.url()).searchParams.get('order')!
}

async function payAndRead(page: Page, reference: string, path: string, signedIn: boolean) {
  await page.getByRole('button', { name: /确认模拟支付/ }).click()
  await expect(page).toHaveURL(
    (url) => url.pathname === '/payment/success' && url.searchParams.get('order') === reference,
  )
  await expect(page.getByRole('heading', { name: '支付成功' })).toBeVisible()
  // The signed-in reader's recent reading entry is written after hydration.
  const opening = signedIn && page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === path,
  )
  await page.getByRole('link', { name: '开始阅读' }).click()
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
  await expect(admin.getByRole('main').getByRole('status')).toContainText('操作成功')
  await expect(order).toContainText('已退款')
  await admin.goto(`/admin/content-review?view=audit&q=${reference}`)
  await expect(admin.getByRole('article').filter({ hasText: '全额退款' })).toContainText(
    '沙盒验收，核对退款后的阅读权限。',
  )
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
    await book.getByRole('link', { name: /继续阅读/ }).click()
    await expect(page).toHaveURL((url) => url.pathname === path)
    await expect(page.getByRole('main')).toContainText(city.memberBody)
    await page.goto('/account/orders')
    await expect(order).toContainText('已支付')
    await expect(order).toContainText(city.title)
  } finally {
    // Even if a post-payment assertion fails, leave the shared reader ready for a new run.
    await refund(adminPage, reference)
  }
  await page.goto('/account/orders')
  await expect(order).toContainText('已退款')
  await page.goto('/account/library')
  await expect(book).toContainText('已失效')
  await expect(book.getByRole('link', { name: /继续阅读|开始阅读/ })).toHaveCount(0)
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
    await lookup.getByRole('button', { name: '查询订单', exact: true }).click()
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
  await expect(order).toContainText('待支付')
  await order.getByText('取消订单', { exact: true }).click()
  await order.getByRole('button', { name: '确认取消' }).click()
  await expect(order).toContainText('已取消')
  await expect(order.getByRole('link', { name: '继续支付' })).toHaveCount(0)
  await page.goto(path)
  await expectLocked(page)
})
