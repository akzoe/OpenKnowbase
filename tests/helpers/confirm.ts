import { expect, type Page } from '@playwright/test'

export async function confirmAction(page: Page, label: string) {
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog).toBeHidden()
}
