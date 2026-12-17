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
    '/legal', '/legal/payment', '/legal/privacy', '/legal/cookies', '/legal/copyright', '/legal/contact',
    '/legal/about', '/learn/retired', '/unknown-page']) {
    await page.goto(path)
    await checkLayout(page)
    await expect(page.getByRole('button', { name: '', exact: true })).toHaveCount(0)
  }
})

test('首页首屏显示阅读与订阅条件，页脚可直接进入法律与帮助', async ({ page }) => {
  await page.goto('/')
  const hero = page.locator('main > header')
  const benefits = hero.getByRole('listitem')
  await expect(benefits).toHaveText([/无需登录.*公开笔记免费读/, /按知识库订阅.*到期不自动续费/, /登录后.*跨设备续读.*会员笔记/])
  await expect(hero).not.toContainText(/最好|第一|领先|顶级|唯一|百分之百/)
  for (const [width, height] of [[320, 568], [768, 768], [1280, 720]]) {
    await page.setViewportSize({ width, height })
    await expect(benefits.last()).toBeInViewport({ ratio: 1 })
  }
  const footer = page.getByRole('navigation', { name: '法律与帮助' })
  for (const id of ['terms', 'privacy', 'cookies', 'copyright', 'contact', 'about', 'creator', 'payment']) {
    await expect(footer.locator(`a[href="/legal/${id}"]`)).toBeVisible()
  }
  await footer.getByRole('link', { name: '联系我们' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('联系我们')
  await page.getByRole('article').getByRole('link', { name: '我的订单' }).click()
  await expect(page).toHaveURL(/\/login\?[^#]*returnTo=%2Faccount%2Forders/i)
})

test('首页、停用页和两套后台使用深浅主题，管理入口可达', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  for (const path of ['/', '/learn/retired', '/admin/login']) {
    await page.goto(path)
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(250, 248, 245)')
    await expect(page.locator('body')).toHaveCSS('font-family', /^Inter,/)
  }
  await login(page, 'admin', '/admin/orders')
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '管理后台' })).toBeVisible()
  const nav = page.getByRole('navigation', { name: '运营入口' })
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(nav).toBeInViewport({ ratio: 1 })
  await nav.getByRole('link', { name: '订单管理' }).click()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(10, 11, 15)')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(254, 253, 251)')
})

test('Payload 编辑页的长标题不会把账户入口挤出手机屏幕', async ({ page }) => {
  await login(page, 'admin', '/admin/orders')
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/admin/collections/users?where[username][equals]=siteadmin')
  const user = page.locator('tbody a[href^="/admin/collections/users/"]').first()
  const title = await user.innerText()
  expect(title.length).toBeGreaterThan(24)
  await user.click()
  await expect(page.locator('.step-nav__last')).toHaveText(title)
  await expect(page.locator('.app-header__account')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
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
  await page.goto('/')
  const hero = page.locator('main > header')
  const workspace = hero.getByRole('link', { name: '进入工作台' })
  await expect(workspace).toHaveAttribute('href', '/creator-dashboard')
  await expect(page.locator('main a[href="/creator-onboarding"]')).toHaveCount(0)
  await checkLayout(page)
  await workspace.click()
  await expect(page).toHaveURL(/\/creator-dashboard$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('创作工作台')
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
