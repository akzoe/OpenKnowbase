import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import * as fc from 'fast-check'
import { books } from '../../scripts/seed-content'
import { requestDemoCode, requireSandbox, test } from '../helpers/login'

test.use({ screenshot: 'off', trace: 'off', video: 'off' })

const edits = fc
  .array(fc.constantFrom('正文', '公开摘要', '＋', '▾', '<&>', '📖', '\n', 'text'), {
    minLength: 1,
    maxLength: 20,
  })
  .map((parts) => parts.join(''))

test('[L7] 展开方式与输入内容不改变运营操作的精确文字和表单名', async ({ adminPage }) => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...books.map((book) => book.title)),
      fc.boolean(),
      edits,
      async (title, keyboard, reason) => {
        await adminPage.goto('/admin/kbs?q=' + encodeURIComponent(title))
        const record = adminPage
          .getByRole('article')
          .filter({ has: adminPage.getByRole('heading', { name: title, exact: true }) })
        for (const name of ['强制停售', '限制阅读']) {
          const toggle = record.getByText(name, { exact: true })
          const form = record.getByRole('form', { name, exact: true })
          await expect(toggle, 'exact operation text').toHaveCount(1, { timeout: 1500 })
          if (keyboard) await toggle.press('Enter')
          else await toggle.click()
          await expect(toggle.locator('..').locator('form'), 'operation form name')
            .toHaveAccessibleName(name, { timeout: 1500 })
          await form.getByLabel(/处理原因/).fill(reason)
          await toggle.click()
          await expect(form).toHaveCount(0)
          await toggle.press('Space')
          await expect(form.getByLabel(/处理原因/)).toHaveValue(reason)
        }
      },
    ),
    { numRuns: 4 },
  )
})

test('[L12] 登录切换后只有验证码请求表单接收邮箱和同意选择', async ({ page }) => {
  requireSandbox()
  await fc.assert(
    fc.asyncProperty(
      fc.boolean(),
      fc.integer({ min: 1, max: 9999 }),
      fc.boolean(),
      async (phone, number, consent) => {
        for (const action of ['Create account', 'Reset password']) {
          await page.goto(phone ? '/login?mode=phone' : '/login')
          const previous = page.getByRole('main')
          await previous
            .getByLabel(phone ? 'Phone number' : 'Email', { exact: true })
            .fill(phone ? String(number) : `old${number}@example.com`)
          await previous.getByRole('checkbox').setChecked(consent)
          await page
            .getByRole('navigation', { name: 'Sign-in help' })
            .getByRole('link', { name: action, exact: true })
            .click()
          // The sandbox rate-limits repeated challenges to the same address.
          const email = `flow${number}-${randomUUID()}@example.com`
          // Keep the previous form addressable during the transition, even on fast hosts.
          await expect(previous.getByRole('button', { name: 'Get demo code' })).toBeVisible()
          await previous.evaluate((main) => {
            const old = document.createElement('form')
            old.innerHTML = '<label>Email<input type="email"></label>'
            main.insertBefore(old, main.firstChild)
          })
          await requestDemoCode(page, email)
          const form = page
            .getByRole('main')
            .locator('form')
            .filter({ has: page.getByLabel('Verification code', { exact: true }) })
          await expect(form.getByLabel('Email', { exact: true })).toHaveValue(email)
          await expect(form.getByRole('checkbox')).toHaveCount(0)
          await expect(form.locator('input[type=hidden][name=consent]')).toHaveValue('on')
          await expect(
            form.getByRole('button', {
              name:
                action === 'Create account' ? 'Register and sign in' : 'Set password and sign in',
            }),
          ).toBeVisible()
        }
      },
    ),
    { numRuns: 2, endOnFailure: true },
  )
})

test('[L15] 多个管理页共用登录，关闭任一新页面不影响原窗口', async ({ adminPage, page }) => {
  await fc.assert(
    fc.asyncProperty(
      fc.shuffledSubarray(['orders', 'users', 'support', 'finance', 'kbs'], {
        minLength: 2,
        maxLength: 3,
      }),
      async (paths) => {
        const context = adminPage.context()
        const siblings = []
        try {
          for (const path of paths) {
            const sibling = await context.newPage()
            siblings.push(sibling)
            await sibling.goto('/admin/' + path)
            await expect(sibling).toHaveURL('/admin/' + path)
            await expect(sibling.getByRole('navigation', { name: '管理后台' })).toBeVisible()
          }
          await siblings[0].close()
          await siblings[1].reload()
          await expect(siblings[1]).toHaveURL('/admin/' + paths[1])
          await adminPage.reload()
          await expect(adminPage).toHaveURL('/admin/orders')
          await page.goto('/admin/' + paths[0])
          await expect(page).toHaveURL((url) => url.pathname === '/login')
        } finally {
          for (const sibling of siblings) if (!sibling.isClosed()) await sibling.close()
        }
      },
    ),
    { numRuns: 3 },
  )
})

test('[L28] 空白和回填笔记都能用精确标签独立编辑摘要与正文', async ({ adminPage }) => {
  const notes = books.flatMap((book) => book.notes)
  await fc.assert(
    fc.asyncProperty(fc.constantFrom(...notes), edits, edits, async (note, summary, body) => {
      await adminPage.goto('/admin/kbs?view=notes&q=' + encodeURIComponent(note.title))
      const row = adminPage
        .getByRole('article')
        .filter({ has: adminPage.getByRole('heading', { name: note.title, exact: true }) })
      await row.getByRole('link', { name: '编辑笔记' }).click()
      await expect(adminPage.getByRole('heading', { name: '编辑笔记' })).toBeVisible()
      const blank = new URL(adminPage.url())
      blank.searchParams.set('note', 'new')
      for (const mode of ['existing', 'new']) {
        if (mode === 'new') await adminPage.goto(blank.href)
        const excerpt = adminPage.getByLabel('公开摘要', { exact: true })
        const text = adminPage.getByLabel('正文', { exact: true })
        await expect(excerpt, 'exact summary label').toHaveValue(mode === 'new' ? '' : note.summary, {
          timeout: 1500,
        })
        await expect(text).toHaveValue(mode === 'new' ? '' : note.body)
        await excerpt.fill(summary)
        await text.fill(body)
        await expect(excerpt).toHaveValue(summary)
        await expect(text).toHaveValue(body)
      }
    }),
    { numRuns: 4 },
  )
})
