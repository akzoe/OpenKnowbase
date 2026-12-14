import { expect, type Page } from '@playwright/test'

// Discover database IDs from the catalog so re-seeding never changes the fixture contract.
export const city = {
  title: '城市观察笔记',
  category: '城市人文',
  publicNote: '在街角停留十五分钟',
  publicBody: '我把长椅画成一条短横线',
  memberNote: '画一张有时间的街区地图',
  memberBody: '蓝铅笔留给傍晚才出现的摊位',
}

export function catalogLink(page: Page, title: string) {
  return page.locator('#explore a[href^="/kb-profile/"]').filter({ hasText: title })
}

export async function openCity(page: Page) {
  await page.goto('/')
  await catalogLink(page, city.title).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(city.title)
}

export async function openMemberNote(page: Page) {
  await openCity(page)
  await page.getByRole('link', { name: new RegExp(city.memberNote) }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(city.memberNote)
  return new URL(page.url()).pathname
}

export async function expectLocked(page: Page) {
  await expect(page.getByRole('heading', { name: '订阅后阅读全文' })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(city.memberBody)
  const id = new URL(page.url()).pathname.split('/').pop()
  const preview = await page.request.get(`/api/knowledge-notes/${id}`)
  expect(preview.status()).toBe(200)
  expect(preview.headers()['cache-control']).toContain('no-store')
  const { note } = await preview.json()
  expect(note.deliveryKind).toBe('locked_preview')
  expect(note).not.toHaveProperty('content')
  expect(await preview.text()).not.toContain(city.memberBody)

  // Check both initial HTML (including embedded React data) and client navigation data.
  for (const rsc of [false, true]) {
    const response = await page.request.get(page.url(), { headers: rsc ? { RSC: '1' } : {} })
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain(rsc ? 'text/x-component' : 'text/html')
    const body = await response.text()
    expect(body).toContain(city.memberNote)
    expect(body).not.toContain(city.memberBody)
  }
}
