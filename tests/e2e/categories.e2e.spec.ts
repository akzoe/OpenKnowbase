import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { test } from '../helpers/login'

test('管理员维护分类目录，重名与无理由变更被拒绝', async ({ adminPage, request }) => {
  const path = '/api/admin/categories'
  const api = adminPage.request
  const headers = { Origin: new URL(adminPage.url()).origin }
  const slug = `field-${randomUUID().slice(0, 12)}`
  const data = { name: `田野手记 ${slug}`, slug, reason: '新增目录', color: '#146556' }
  expect((await request.get(path)).status()).toBe(401)
  const created = await api.post(path, { headers, data })
  expect(created.status()).toBe(201)
  const { category: { id } } = await created.json()
  try {
    expect((await api.post(path, { headers, data })).status()).toBe(409)
    expect((await api.patch(path, { headers, data: { id, isActive: false } })).status()).toBe(400)
    expect((await api.patch(path, { headers, data: { id, sortOrder: 3 } })).status()).toBe(200)
    const updated = await api.patch(path, { headers, data: { id, isActive: false, reason: '暂时隐藏' } })
    expect(updated.status()).toBe(200)
    const list = await api.get(path)
    expect((await list.json()).categories).toContainEqual(expect.objectContaining({
      id, slug, isActive: false, sortOrder: 3, color: data.color,
    }))
  } finally {
    const removed = await api.delete(path, { headers, data: { id, reason: '清理验收数据' } })
    expect(removed.status()).toBe(200)
    expect(await removed.json()).toMatchObject({ success: true, affectedReferenceCount: 0 })
  }
  expect((await (await api.get(path)).json()).categories).not.toContainEqual(expect.objectContaining({ id }))
})
