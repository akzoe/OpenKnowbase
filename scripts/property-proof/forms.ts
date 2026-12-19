import type { Fault } from './types'

const spec = 'tests/e2e/forms.e2e.spec.ts'
const helper = 'tests/helpers/login.ts'
const operations = "        await adminPage.goto('/admin/kbs?q=' + encodeURIComponent(title))"
const editor = '      const blank = new URL(adminPage.url())'
const consent = "  await expect(main.getByRole('alert')).toHaveCount(0)"

export default [
  {
    suite: 'forms',
    tag: 'L7',
    file: spec,
    before: operations,
    after:
      operations +
      `
        await adminPage.addStyleTag({ content: 'article details > summary::before { content: "▾" !important }' })`,
    failure: 'operation form name',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L7: CSS-generated text on the summary enters the aria-labelledby form name.',
  },
  {
    suite: 'forms',
    tag: 'L7',
    file: spec,
    before: operations,
    after:
      operations +
      `
        await adminPage.evaluate(() => {
          const restore = () => {
            for (const icon of document.querySelectorAll('article summary .disclosure-icon:empty')) {
              icon.textContent = '▾'
            }
          }
          new MutationObserver(restore).observe(document.body, { childList: true, subtree: true })
          restore()
        })`,
    failure: 'exact operation text',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L7: an aria-hidden text glyph still enters Playwright exact text matching.',
  },
  {
    suite: 'forms',
    tag: 'L12',
    file: helper,
    before:
      "  const form = main.locator('form').filter({ has: device.getByRole('button', { name: 'Get demo code' }) })",
    after: '  const form = main',
    failure: 'strict mode violation: .*Email.*resolved to 2 elements',
    kind: 'reconstruction',
    evidence:
      'd5f1d81:tests/e2e/phone.e2e.spec.ts scoped the field to main. Recreate overlapping forms using today’s email workflow.',
  },
  {
    suite: 'forms',
    tag: 'L12',
    file: helper,
    before: consent,
    after: consent + "\n  await main.getByRole('checkbox').check({ timeout: 1500 })",
    failure: 'locator.check: Timeout 1500ms exceeded',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L12: attempting consent again after the challenge replaces the checkbox with hidden consent.',
  },
  {
    suite: 'forms',
    tag: 'L15',
    file: helper,
    before: `    const context = await browser.newContext({ baseURL })
    const page = await context.newPage()`,
    after: '    const page = await browser.newPage({ baseURL })',
    edits: [{ file: helper, before: 'await context.close()', after: 'await page.close()' }],
    failure: 'Please use browser.newContext\\(\\)',
    kind: 'historical',
    evidence: '437dedf^:tests/helpers/login.ts used browser.newPage and closed only that page.',
  },
  {
    suite: 'forms',
    tag: 'L28',
    file: spec,
    before: editor,
    after:
      `      await adminPage.evaluate(() => {
        for (const id of ['kb-summary', 'kb-body']) {
          const field = document.getElementById(id)!
          const label = document.querySelector('label[for="' + id + '"]')!
          label.removeAttribute('for')
          label.append(field)
        }
      })
` + editor,
    failure: 'exact summary label',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L28: wrapping populated textareas in their labels includes initial content in exact label matching.',
  },
] satisfies Fault[]
