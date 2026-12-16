import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { fillPrivate, phoneLogin, requireSandbox } from '../helpers/login'

// The sandbox page displays a one-time code. Keep it out of failure artifacts.
test.use({ screenshot: 'off', trace: 'off', video: 'off' })

test('预览专用手机号完成模拟验证后，可在另一个浏览器会话登录', async ({
  browser,
  baseURL,
  page,
}) => {
  requireSandbox()
  const phone = '13800000099'
  const passphrase = randomUUID()
  const setup = await browser.newPage({ baseURL })
  try {
    await setup.goto('/recover?intent=setup')
    await expect(setup.getByRole('heading', { level: 1 })).toHaveText('设置密码')
    await setup.getByLabel('手机号', { exact: true }).fill(phone)
    await setup.getByRole('checkbox').check()
    await setup.getByRole('button', { name: '获取模拟验证码' }).click()
    const code = await setup.locator('#code-hint strong').innerText()
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid sandbox verification code format')
    await fillPrivate(setup.getByLabel('验证码', { exact: true }), code)
    await fillPrivate(setup.getByLabel('新密码', { exact: true }), passphrase)
    await setup.getByRole('button', { name: '设置新密码并登录' }).click()
    await expect(setup).toHaveURL('/account/orders')
  } finally {
    await setup.close()
  }

  await page.goto('/login')
  await phoneLogin(page, phone, passphrase)
  await expect(page).toHaveURL('/account/library')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('我的知识库')
})
