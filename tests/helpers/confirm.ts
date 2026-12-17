import { expect, type Page } from '@playwright/test'

export async function confirmAction(page: Page, label: string) {
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('button', { name: new URL(page.url()).pathname.startsWith('/admin/') ? '取消' : 'Cancel', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog).toBeHidden()
}
