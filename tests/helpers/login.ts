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

export async function requestDemoCode(device: Page, email: string) {
  const main = device.getByRole('main')
  const send = main.getByRole('button', { name: 'Get demo code' })
  await expect(send).toBeVisible()
  const form = main.locator('form').filter({ has: device.getByRole('button', { name: 'Get demo code' }) })
  await fillPrivate(form.getByLabel('Email', { exact: true }), email)
  await form.getByRole('checkbox').check()
  await send.click()
  await expect(main.locator('#code-hint strong').or(main.getByRole('alert'))).toBeVisible()
  await expect(main.getByRole('alert')).toHaveCount(0)
  const code = await main.locator('#code-hint strong').innerText()
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid preview code')
  return code
}

export async function verifyEmail(device: Page, email: string, password: string | null, action: string) {
  const main = device.getByRole('main')
  const code = await requestDemoCode(device, email)
  await fillPrivate(main.getByLabel('Verification code', { exact: true }), code)
  if (password) await fillPrivate(main.getByLabel('New password', { exact: true }), password)
  await main.getByRole('button', { name: action, exact: true }).click()
}

export async function phoneLogin(page: Page, phone: string, passphrase: string) {
  requireSandbox()
  if (!passphrase) {
    throw new Error(
      'Run against the seeded preview with OKB_LOCAL=1, OKB_SANDBOX=1 and OKB_SEED_PASSWORD',
    )
  }

  if (new URL(page.url()).searchParams.get('mode') !== 'phone') {
    await page.getByRole('link', { name: 'Phone sign-in', exact: true }).click()
  }
  await loginWithPassword(page, 'Phone number', phone, passphrase)
}

export async function loginWithPassword(page: Page, label: 'Phone number' | 'Email', value: string, passphrase: string) {
  requireSandbox()
  const form = page.getByRole('main').locator('form').filter({ has: page.getByLabel('Password', { exact: true }) })
  await fillPrivate(form.getByLabel(label, { exact: true }), value)
  await fillPrivate(form.getByLabel('Password', { exact: true }), passphrase)
  await form.getByRole('checkbox').check()
  await form.getByRole('button', { name: 'Sign in', exact: true }).click()
}

export async function signIn(page: Page, role: keyof typeof phones) {
  await phoneLogin(page, phones[role], process.env.OKB_SEED_PASSWORD || '')
}

export async function login(page: Page, role: keyof typeof phones, returnTo = '/account/library') {
  await page.goto(`/login?mode=phone&returnTo=${encodeURIComponent(returnTo)}`)
  await signIn(page, role)
  await expect(page).toHaveURL((url) => url.pathname === returnTo)
}

// Keep the original customer or creator session open while the reviewer takes action.
export const test = base.extend<{ adminPage: Page }>({
  adminPage: async ({ browser, baseURL }, providePage) => {
    const context = await browser.newContext({ baseURL })
    const page = await context.newPage()
    try {
      await login(page, 'admin', '/admin/orders')
      await providePage(page)
    } finally {
      await context.close()
    }
  },
})
