import { expect, test } from '@playwright/test'
import { pixel } from '../helpers/avatar'
import { login } from '../helpers/login'

test('读者可以上传、重新读取并移除自己的头像', async ({ page, request }) => {
  const path = '/api/v1/account/avatar'
  await login(page, 'reader', '/account/profile')
  const form = page.getByRole('form', { name: '账户头像' })
  // Never replace an unrelated existing avatar, even on a development server.
  expect((await page.request.get(path)).status()).toBe(404)
  try {
    await form.getByLabel('选择头像').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: pixel })
    await form.getByRole('button', { name: '上传头像' }).click()
    await expect(form.getByRole('status')).toHaveText('头像已更新。')
    await page.reload()
    await expect(form.getByRole('img', { name: '当前头像' })).toHaveJSProperty('naturalWidth', 1)
    expect(await (await page.request.get(path)).body()).toEqual(pixel)
    expect((await request.get(path)).status()).toBe(401)
    await form.getByRole('button', { name: '移除头像' }).click()
    await expect(form.getByRole('status')).toHaveText('头像已移除。')
    expect((await page.request.get(path)).status()).toBe(404)
  } finally {
    const remaining = await page.request.get(path)
    if (remaining.ok() && (await remaining.body()).equals(pixel)) {
      await page.request.delete(path, { headers: { origin: new URL(page.url()).origin } })
    }
  }
})
