import { expect, test } from '@playwright/test'
import { signIn } from '../helpers/login'

test('登录页可用眼睛按钮显示或隐藏密码', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/login?returnTo=%2Faccount%2Flibrary')
  const field = page.getByLabel('Password', { exact: true })
  const show = page.getByRole('button', { name: 'Show password', exact: true })
  const hide = page.getByRole('button', { name: 'Hide password', exact: true })

  await expect(field).toHaveAttribute('type', 'password')
  await expect(show.locator('svg[aria-hidden="true"]')).toBeVisible()
  await expect(show).toHaveText('')
  await field.fill('demo input')
  await show.click()
  await expect(field).toHaveAttribute('type', 'text')
  await expect(hide.locator('svg[aria-hidden="true"]')).toBeVisible()
  await expect(hide).toHaveText('')
  await expect(hide).toBeFocused()
  await hide.press('Space')
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveValue('demo input')
  await expect(show).toBeFocused()
})

test('手机号登录后返回我的知识库，可保存个人资料并退出账户', async ({ page }) => {
  await page.goto('/account/library')
  await expect(page).toHaveURL(
    (url) => url.pathname === '/login' && url.searchParams.get('returnTo') === '/account/library',
  )
  await signIn(page, 'reader')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My library')
  const menu = page.getByRole('button', { name: 'My account' })
  await menu.click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Profile' }).click()
  await expect(page).toHaveURL('/account/profile')
  const field = page.locator('input[name="displayName"]')
  const original = await field.inputValue()
  const changed = original === '午后读者' ? '清晨读者' : '午后读者'
  async function save(name: string) {
    await field.fill(name)
    await page.getByRole('button', { name: 'Save profile' }).click()
    await expect(page.getByText('Profile saved.', { exact: true })).toBeVisible()
    await page.reload()
    await expect(field).toHaveValue(name)
  }
  await save(changed)
  await save(original)
  await menu.click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/account/orders')
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})
