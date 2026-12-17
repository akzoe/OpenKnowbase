import { expect, test, type Page } from '@playwright/test'
import { login } from '../helpers/login'

test.use({ screenshot: 'off', trace: 'off', video: 'off' })

async function checkLayout(page: Page) {
  await expect(page.locator('main h1').first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const problems = await page.evaluate(() => {
      const root = document.documentElement
      const errors: string[] = []
      if (root.scrollWidth > root.clientWidth + 1) errors.push(`page width ${root.scrollWidth}`)
      for (const el of document.querySelectorAll('h1, button, input, select, textarea, summary')) {
        const rect = el.getBoundingClientRect()
        if (rect.width && (rect.left < -1 || rect.right > root.clientWidth + 1)) errors.push(el.tagName)
      }
      const nav = document.querySelector('nav[aria-label="管理后台"]')
      if (nav && root.clientWidth <= 375) {
        const rows = new Set<number>()
        for (const link of nav.querySelectorAll('a')) {
          rows.add(link.offsetTop)
          const label = document.createRange()
          label.selectNodeContents(link)
          if (label.getClientRects().length > 1) errors.push(`导航文字换行 ${link.textContent}`)
        }
        if (rows.size > 2) errors.push('后台导航超过两行')
      }
      return errors
    })
    expect.soft(problems, `${new URL(page.url()).pathname} at ${width}px`).toEqual([])
  }
}

test('公开页面在手机和桌面显示完整，按钮都有可读名称', async ({ page }) => {
  for (const path of ['/', '/login', '/login?mode=register', '/recover', '/orders/lookup', '/account',
    '/legal', '/legal/payment', '/learn/retired', '/unknown-page']) {
    await page.goto(path)
    await checkLayout(page)
    await expect(page.getByRole('button', { name: '', exact: true })).toHaveCount(0)
  }
})

test('读者账户和创作者申请表单在窄屏内可用', async ({ page }) => {
  await login(page, 'reader')
  await checkLayout(page)
  for (const path of ['/account/profile', '/account/orders', '/support', '/creator-onboarding']) {
    await page.goto(path)
    await checkLayout(page)
  }
})

test('创作者工作台、商品和笔记编辑页适配窄屏', async ({ page }) => {
  await login(page, 'creator', '/creator-dashboard')
  await checkLayout(page)
  const product = await page.locator('main a[href^="/creator-products/"]').first().getAttribute('href')
  if (!product) throw new Error('创作者示例账户缺少知识库')
  for (const path of [product, '/creator-earnings', '/kb-create', `/kb-note-edit/new?base=${product.split('/').pop()}`]) {
    await page.goto(path)
    await checkLayout(page)
  }
})

test('管理后台七个入口在手机和桌面都能完整显示', async ({ page }) => {
  await login(page, 'admin', '/admin/orders')
  await checkLayout(page)
  for (const section of ['users', 'kbs', 'content-review', 'support', 'finance', 'reconciliation']) {
    await page.goto(`/admin/${section}`)
    await checkLayout(page)
  }
})
