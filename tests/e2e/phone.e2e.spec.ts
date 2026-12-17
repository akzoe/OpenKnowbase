import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { loginWithPassword, requireSandbox, verifyEmail } from '../helpers/login'

test.use({ screenshot: 'off', trace: 'off', video: 'off' })

test('新读者模拟邮箱验证后换机找回原账户，旧设备须用新密码登录', async ({ page, browser, baseURL }) => {
  requireSandbox()
  const email = `${randomUUID()}@example.com`
  const original = randomUUID()
  const replacement = randomUUID()
  const name = `读者-${randomUUID().slice(0, 8)}`
  await page.goto('/login?mode=register&returnTo=%2Faccount%2Fprofile')
  await verifyEmail(page, email, original, 'Register and sign in')
  await expect(page).toHaveURL('/account/profile')
  await page.getByLabel('Display name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Profile saved.', { exact: true })).toBeVisible()

  const mobile = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true })
  try {
    await mobile.goto('/login?returnTo=%2Faccount%2Fprofile')
    await mobile.getByRole('link', { name: 'Reset password', exact: true }).click()
    await verifyEmail(mobile, email, replacement, 'Set password and sign in')
    await expect(mobile).toHaveURL('/account/profile')
    await expect(mobile.getByLabel('Display name', { exact: true })).toHaveValue(name)
    await page.reload()
    await expect(page).toHaveURL(url => url.pathname === '/login')
    await loginWithPassword(page, 'Email', email, original)
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Sign-in failed')
    await loginWithPassword(page, 'Email', email, replacement)
    await expect(page).toHaveURL('/account/profile')
    await expect(page.getByLabel('Display name', { exact: true })).toHaveValue(name)
  } finally {
    await mobile.close()
  }
})
