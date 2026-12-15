import { expect } from '@playwright/test'
import { test } from '../helpers/login'

test('管理员创建子站、添加首页并发布，离线后游客无法再访问', async ({ adminPage, request }) => {
  const api = adminPage.request
  const origin = new URL(adminPage.url()).origin
  const slug = `okb-test-${Date.now()}`
  const publicPath = `/api/v1/public/subsites/${slug}`
  const text = '把今天听到的街道声音画成一张地图。'
  const me = await api.get('/api/v1/account/me')
  expect(me.status()).toBe(200)
  const ownerId = String((await me.json()).data.user.id)

  async function write(path: string, data: Record<string, unknown>, status = 200) {
    const response = await api.post(path, { headers: { Origin: origin }, data })
    expect(response.status(), path).toBe(status)
    const result = await response.json()
    expect(result.error).toBeNull()
    return result.data
  }

  const site = await write('/api/v1/subsites', { name: '城市声音地图', slug, ownerId }, 201)
  const root = `/api/v1/subsites/${site.subsiteId}`
  const page = await write(
    `${root}/pages`,
    {
      revision: site.revision,
      key: 'home',
      title: '街道录音',
      blocks: [{ kind: 'text', text }],
    },
    201,
  )
  const home = await write(`${root}/pages/home`, { pageId: page.id, revision: page.revision })
  expect((await request.get(publicPath)).status()).toBe(404)
  const published = await write(`${root}/publish`, { revision: home.revision })
  try {
    const live = await request.get(publicPath)
    expect(live.status()).toBe(200)
    const { data } = await live.json()
    expect(data).toMatchObject({
      versionNo: 1,
      subsite: { slug },
      snapshot: {
        homePageId: page.id,
        pages: [{ id: page.id, key: 'home', blocks: [{ kind: 'text', text }] }],
      },
    })
  } finally {
    await write(`${root}/offline`, { revision: published.revision })
  }
  const offline = await request.get(publicPath)
  expect(offline.status()).toBe(404)
  expect(await offline.text()).not.toContain(text)
})
