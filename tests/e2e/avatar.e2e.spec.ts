import { expect, test } from '@playwright/test'
import { confirmAction } from '../helpers/confirm'
import { pixel } from '../helpers/avatar'
import { login } from '../helpers/login'

test('读者可以上传、重新读取并移除自己的头像', async ({ page, request }) => {
  const path = '/api/v1/account/avatar'
  await login(page, 'reader', '/account/profile')
  const form = page.getByRole('form', { name: 'Profile photo' })
  // Never replace an unrelated existing avatar, even on a development server.
  expect((await page.request.get(path)).status()).toBe(404)
  try {
    await form.getByLabel('Choose a photo').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: pixel })
    await form.getByRole('button', { name: 'Upload photo' }).click()
    await expect(form.getByRole('status')).toHaveText('Profile photo updated.')
    await page.reload()
    await expect(form.getByRole('img', { name: 'Current photo' })).toHaveJSProperty('naturalWidth', 1)
    expect(await (await page.request.get(path)).body()).toEqual(pixel)
    expect((await request.get(path)).status()).toBe(401)
    await page.setViewportSize({ width: 320, height: 640 })
    const remove = form.getByRole('button', { name: 'Remove photo' })
    const dialog = page.getByRole('alertdialog', { name: 'Remove profile photo?' })
    let deletions = 0
    page.on('request', request => {
      if (request.method() === 'DELETE' && new URL(request.url()).pathname === path) deletions++
    })
    await remove.click()
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(remove).toBeFocused()
    expect(deletions).toBe(0)
    await remove.press('Enter')
    await confirmAction(page, 'Remove')
    await expect(form.getByRole('status')).toHaveText('Profile photo removed.')
    expect(deletions).toBe(1)
    expect((await page.request.get(path)).status()).toBe(404)
  } finally {
    const remaining = await page.request.get(path)
    if (remaining.ok() && (await remaining.body()).equals(pixel)) {
      await page.request.delete(path, { headers: { origin: new URL(page.url()).origin } })
    }
  }
})
