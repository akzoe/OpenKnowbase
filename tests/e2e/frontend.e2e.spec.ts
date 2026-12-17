import { expect, test, type Page } from '@playwright/test'
import { catalogLink, city, expectLocked, openCity, openMemberNote } from '../helpers/catalog'

async function capturePreview(page: Page, name: string) {
  // Load the cards below the fold before the full-page mobile capture.
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      Array.from(document.images, (image) => {
        image.loading = 'eager'
        return image.decode()
      }),
    )
  })
  await page.screenshot({
    path: `test-results/previews/${name}.png`,
    fullPage: true,
    animations: 'disabled',
  })
}

test('按分类、排序和关键词查找知识库，并能清除无结果的筛选', async ({ page }) => {
  await page.goto('/')
  const podcast = catalogLink(page, 'Podcasting from Scratch')
  await expect(catalogLink(page, city.title)).toBeVisible()
  await expect(podcast).toBeVisible()
  await capturePreview(page, 'home-desktop')
  const cards = page.locator('#explore article')
  const count = page.locator('#explore [aria-live="polite"]')
  const more = page.getByRole('link', { name: 'Load more knowledge bases' })
  await expect(cards).toHaveCount(6)
  await expect(count).toHaveText('Showing 6')
  await more.click()
  await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(8)
  await expect(count).toHaveText(`${await more.isVisible() ? 'Showing' : 'Total'} ${await cards.count()}`)

  const category = page.getByRole('link', { name: city.category, exact: true })
  await category.click()
  await expect(category).toHaveAttribute('aria-current', 'page')
  await expect(count).toHaveText(`Total ${await cards.count()}`)
  await expect(more).toHaveCount(0)
  await expect(podcast).toHaveCount(0)
  await expect(catalogLink(page, city.title)).toBeVisible()
  await page.getByRole('link', { name: 'Recently updated' }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('sort') === 'latest')

  await page.getByRole('link', { name: 'Open knowledge base search' }).click()
  await expect(page).toHaveURL((url) => url.hash === '#search-knowledge-bases')
  const search = page.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('Podcasting')
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page).toHaveURL((url) => url.hash === '#explore')
  await expect(page.getByRole('heading', { name: 'No matching knowledge bases' })).toBeVisible()
  await expect(cards).toHaveCount(0)
  await expect(count).toHaveCount(0)
  await expect(more).toHaveCount(0)
  await page.getByRole('link', { name: 'Clear search and filters' }).click()
  await expect(search).toHaveValue('')
  await expect(cards).toHaveCount(6)
  await expect(count).toHaveText('Showing 6')
  await search.fill('Podcasting')
  await search.press('Enter')
  await expect(page.getByRole('heading', { name: /Results for .*Podcasting/ })).toBeVisible()
  await expect(podcast).toBeVisible()
  await expect(catalogLink(page, city.title)).toHaveCount(0)
  await expect(count).toHaveText(`Total ${await cards.count()}`)
  await expect(more).toHaveCount(0)
})

test('失效分类提示清除筛选，清除后恢复目录', async ({ page }) => {
  await page.goto('/?category=missing-category-e2e#explore')
  const feed = page.locator('#explore')
  await expect(feed.getByRole('searchbox')).toHaveValue('')
  const message = feed.getByText('This category is unavailable. Clear filters to see all knowledge bases.')
  const clear = feed.getByRole('link', { name: 'Clear search and filters' })
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(message).toBeVisible()
    await expect(clear).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await clear.click()
  await expect(page).toHaveURL((url) => url.pathname === '/' && !url.search)
  await expect(catalogLink(page, city.title)).toBeVisible()
})

test('长关键词、计数和排序在手机和桌面都不横向溢出', async ({ page }) => {
  const q = 'Start at your nearest corner and look closely at benches, stalls and sidewalks'
  await page.goto(`/?${new URLSearchParams({ q })}#explore`)
  await expect(page.locator('#feed-title')).toContainText(q)
  await expect(page.locator('#explore article')).toHaveCount(1)
  const count = page.locator('#explore [aria-live="polite"]')
  await expect(count).toHaveText('Total 1')
  const sort = page.getByRole('navigation', { name: 'Sort results' })
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 812 })
    await expectNoOverflow(page)
    for (const element of [page.locator('#feed-title'), count, sort]) {
      await expect(element).toBeVisible()
      const bounds = await element.boundingBox()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1)
    }
  }
})

test('从知识库查看创作者，再返回目录阅读公开笔记', async ({ page }) => {
  await openCity(page)
  await capturePreview(page, 'kb-profile')
  await page.locator('main a[href="/creator-profile/lincheng"]').click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lin Cheng')
  await page.getByRole('link', { name: new RegExp(city.title) }).click()
  await page.getByRole('link', { name: new RegExp(city.publicNote) }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(city.publicNote)
  await expect(page.getByRole('main')).toContainText(city.publicBody)
})

test('游客只能看会员笔记摘要，Payload 笔记接口不公开', async ({ page }) => {
  const path = await openMemberNote(page)
  await expectLocked(page)
  const id = path.split('/').pop()
  for (const endpoint of ['/api/notes', `/api/notes/${id}`]) {
    const response = await page.request.get(endpoint, { maxRedirects: 0 })
    expect([401, 403, 404], endpoint).toContain(response.status())
    expect(await response.text()).not.toContain(city.memberBody)
  }
})

async function expectNoOverflow(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width, page.url()).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
}

test.describe('手机浏览', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })

  test('窄屏可从发现页进入订阅确认页，正文和表单不横向溢出', async ({ page }) => {
    await page.goto('/')
    const link = catalogLink(page, city.title)
    await expect(link).toBeVisible()
    await expectNoOverflow(page)
    await capturePreview(page, 'home-mobile')
    await link.tap()
    const note = page.getByRole('link', { name: new RegExp(city.memberNote) })
    await expect(note).toBeVisible()
    await expectNoOverflow(page)
    await note.tap()
    const subscribe = page.getByRole('link', { name: 'Subscribe', exact: true })
    await expect(subscribe).toBeVisible()
    await expectNoOverflow(page)
    await subscribe.tap()
    await expect(page.getByRole('heading', { name: 'Confirm order' })).toBeVisible()
    await expect(page.locator('input[name="phone"]')).toBeVisible()
    await expectNoOverflow(page)
  })
})
