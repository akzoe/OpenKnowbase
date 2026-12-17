import { randomInt } from 'node:crypto'
import { expect } from '@playwright/test'
import { confirmAction } from '../helpers/confirm'
import { catalogLink } from '../helpers/catalog'
import { phoneLogin, test } from '../helpers/login'

test('强制停售保留已购阅读权，解除停售后由创作者开售，阅读限制可独立恢复', async ({
  page,
  browser,
  baseURL,
  adminPage,
  request,
}) => {
  const title = '从零开始做播客'
  const passage = '录完给每个追问旁边写一句所得'
  const query = `?q=${encodeURIComponent(title)}`
  await page.goto(`/${query}`)
  await catalogLink(page, title).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  const baseId = new URL(page.url()).pathname.split('/').pop()
  await page.getByRole('link', { name: /把履历问题改成场景问题/ }).click()
  await expect(page.getByRole('heading', { name: '订阅后阅读全文' })).toBeVisible()
  const notePath = new URL(page.url()).pathname
  const noteApi = `/api/knowledge-notes/${notePath.split('/').pop()}`

  // The buyer has a unique guest order. The creator and reviewer have independent sessions.
  await page.getByRole('link', { name: '订阅知识库', exact: true }).click()
  await page.locator('input[name="phone"]').fill(`137${randomInt(10000000, 100000000)}`)
  await page.getByRole('radio', { name: /30\s*天/ }).check()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: '提交订单' }).click()
  await page.getByRole('button', { name: /确认模拟支付/ }).click()
  await expect(page.getByRole('heading', { name: '支付成功' })).toBeVisible()
  const reference = new URL(page.url()).searchParams.get('order')
  if (!reference) throw new Error('The successful payment has no order reference')

  async function govern(action: string, confirm: string, state: string) {
    await adminPage.goto(`/admin/kbs${query}`)
    const record = adminPage.getByRole('article').filter({ hasText: title })
    await record.getByText(action, { exact: true }).click()
    const form = record.getByRole('form', { name: action, exact: true })
    await form.getByLabel(/处理原因/).fill(`沙盒审核记录：${action}`)
    await form.getByRole('button', { name: confirm, exact: true }).click()
    if (action === '强制停售') await confirmAction(adminPage, '确定强制停售')
    if (action === '限制阅读') await confirmAction(adminPage, '确定限制知识库阅读')
    await expect(adminPage.getByRole('main').getByRole('status')).toContainText('操作成功')
    await expect(record).toContainText(state)
  }

  // A different visitor must see the same sale state in discovery and direct checkout.
  async function expectOnSale(active: boolean) {
    const catalog = await request.get(`/api/discovery${query}`)
    expect(catalog.status()).toBe(200)
    expect((await catalog.json()).knowledgeBases).toMatchObject(active ? [{ title }] : [])
    const checkout = await request.get(`/checkout/${baseId}`)
    expect(checkout.status()).toBe(200)
    expect(await checkout.text()).toContain(active ? '提交订单' : '暂时无法订阅')
  }

  const creator = await browser.newPage({ baseURL })
  try {
    await page.getByRole('link', { name: '开始阅读' }).click()
    await expect(page.getByRole('main')).toContainText(passage)
    const product = `/creator-products/${baseId}`
    await creator.goto(`/login?returnTo=${encodeURIComponent(product)}`)
    await phoneLogin(creator, '13800000011', process.env.OKB_SEED_PASSWORD || '')
    await expect(creator.getByRole('heading', { level: 1 })).toHaveText(title)
    const start = creator.getByRole('button', { name: '开始销售' })
    await expect(creator.getByRole('button', { name: '停止销售' })).toBeVisible()

    await govern('强制停售', '确认停售', '强制停售中')
    try {
      await expectOnSale(false)
      await creator.reload()
      await expect(creator.locator('#sale')).toContainText('平台停售')
      await expect(start).toHaveCount(0)
      await page.goto(notePath)
      await expect(page.getByRole('main')).toContainText(passage)
    } finally {
      await govern('解除强制停售', '确认解除停售', '已停售')
      await creator.reload()
      await expect(start).toBeVisible()
      await expectOnSale(false)
      await start.click()
      await confirmAction(creator, '确定开始销售')
      await expect(creator.getByRole('button', { name: '停止销售' })).toBeVisible()
    }
    await expectOnSale(true)

    await govern('限制阅读', '确认限制', '已限制阅读')
    try {
      await page.goto(notePath)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('内容暂时不可用')
      const restricted = await page.request.get(noteApi)
      expect(restricted.status()).toBe(200)
      const { note } = await restricted.json()
      expect(note.deliveryKind).toBe('temporarily_restricted')
      expect(note).not.toHaveProperty('content')
      const html = await page.content()
      expect(html).not.toContain(passage)
      expect(html).not.toContain('沙盒审核记录')
    } finally {
      await govern('解除阅读限制', '确认解除限制', '未限制阅读')
    }
    await page.goto(notePath)
    await expect(page.getByRole('main')).toContainText(passage)
    await expectOnSale(true)
  } finally {
    await creator.close()
    await adminPage.goto(`/admin/orders?q=${reference}`)
    const order = adminPage.getByRole('article').filter({ hasText: reference })
    await order.getByText('全额退款', { exact: true }).click()
    await order.getByLabel(/退款原因/).fill('沙盒验收完成，退回本次测试订单。')
    await order.getByRole('button', { name: '确认退款' }).click()
    await confirmAction(adminPage, '确定退款')
    await expect(order).toContainText('已退款')
  }
})
