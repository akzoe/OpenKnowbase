import { expect, test } from '@playwright/test'
import { signIn } from '../helpers/login'

test('手机号登录后返回我的知识库，可保存个人资料并退出账户', async ({ page }) => {
  await page.goto('/account/library')
  await expect(page).toHaveURL(
    (url) => url.pathname === '/login' && url.searchParams.get('returnTo') === '/account/library',
  )
  await signIn(page, 'reader')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('我的知识库')
  const menu = page.getByRole('button', { name: '我的账户' })
  await menu.click()
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '个人资料' }).click()
  await expect(page).toHaveURL('/account/profile')
  const field = page.locator('input[name="displayName"]')
  const original = await field.inputValue()
  const changed = original === '午后读者' ? '清晨读者' : '午后读者'
  async function save(name: string) {
    await field.fill(name)
    await page.getByRole('button', { name: '保存资料' }).click()
    await expect(page.getByText('资料已保存。', { exact: true })).toBeVisible()
    await page.reload()
    await expect(field).toHaveValue(name)
  }
  await save(changed)
  await save(original)
  await menu.click()
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/account/orders')
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})
