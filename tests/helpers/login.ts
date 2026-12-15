import { expect, test as base, type Locator, type Page } from '@playwright/test'

const phones = {
  admin: '13800000001',
  creator: '13800000002',
  reader: '13800000003',
}

export function requireSandbox() {
  if (process.env.OKB_LOCAL !== '1' || process.env.OKB_SANDBOX !== '1') {
    throw new Error('These journeys require OKB_LOCAL=1 and OKB_SANDBOX=1')
  }
}

// Locator failures can include fill arguments in the Playwright call log.
export async function fillPrivate(field: Locator, value: string) {
  await expect(field).toBeEditable()
  try {
    await field.fill(value)
  } catch {
    throw new Error('Could not fill the private form field')
  }
}

export async function phoneLogin(page: Page, phone: string, passphrase: string) {
  requireSandbox()
  if (!passphrase) {
    throw new Error(
      'Run against the seeded preview with OKB_LOCAL=1, OKB_SANDBOX=1 and OKB_SEED_PASSWORD',
    )
  }

  const form = page.getByRole('main')
  await form.getByLabel('手机号', { exact: true }).fill(phone)
  await fillPrivate(form.getByLabel('密码', { exact: true }), passphrase)
  await form.getByRole('checkbox').check()
  await form.getByRole('button', { name: '登录', exact: true }).click()
}

export async function signIn(page: Page, role: keyof typeof phones) {
  await phoneLogin(page, phones[role], process.env.OKB_SEED_PASSWORD || '')
}

export async function login(page: Page, role: keyof typeof phones, returnTo = '/account/library') {
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`)
  await signIn(page, role)
  await expect(page).toHaveURL((url) => url.pathname === returnTo)
}

// Keep the original customer or creator session open while the reviewer takes action.
export const test = base.extend<{ adminPage: Page }>({
  adminPage: async ({ browser, baseURL }, providePage) => {
    const page = await browser.newPage({ baseURL })
    try {
      await login(page, 'admin', '/admin/orders')
      await providePage(page)
    } finally {
      await page.close()
    }
  },
})
