import type { Fault } from './types'

const layout = 'tests/e2e/layout.e2e.spec.ts'
const commerce = 'tests/e2e/commerce.e2e.spec.ts'

function restoreCss(anchor: string, css: string) {
  return {
    file: layout,
    before: anchor,
    after: anchor + '\n  await page.addStyleTag({ content: ' + JSON.stringify(css) + ' })',
  }
}

const staleTokens = [
  [
    'color:var(--foreground-primary)',
    'color:var(--ink)',
    'checkout probe inherited transparent ink',
  ],
  [
    'background-color:var(--brand-8)',
    'background-color:var(--accent)',
    'checkout probe has transparent tint',
  ],
].flatMap(([before, after, message]) =>
  ['commerce', 'theme'].map((suite) => ({
    suite,
    tag: 'L23',
    file: commerce,
    before,
    after,
    failure: suite === 'theme' ? 'unknown checkout probe token' : message,
    kind: 'historical' as const,
    evidence: `9ab70b0:${commerce} used ${after} before theme migration.`,
  })),
)

export default [
  {
    suite: 'layout',
    tag: 'L16',
    ...restoreCss(
      "const signIn = nav.getByRole('link', { name: 'Sign in' })",
      '@media (max-width: 22rem) { .site-nav { font-size: 0.875rem !important } .site-login { padding-inline: 0.875rem !important } }',
    ),
    failure: 'sign-in wrapped away from discover',
    kind: 'reconstruction',
    evidence:
      '83fa64f:src/app/(frontend)/styles.css mobile sizes before f93f168 added narrow English overrides.',
  },
  {
    suite: 'layout',
    tag: 'L16',
    ...restoreCss(
      'await expect(links).toHaveCount(7)',
      'nav[aria-label="管理后台"] { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)) }',
    ),
    failure: 'admin navigation label wrapped',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L16 describes four equal columns splitting the longer fourth label at 320px.',
  },
  {
    suite: 'layout',
    tag: 'L22',
    ...restoreCss(
      'await expect(label).toBeVisible()',
      '.app-header__step-nav-wrapper, .app-header__step-nav { min-inline-size: auto !important }',
    ),
    failure: 'Payload account outside viewport',
    kind: 'reconstruction',
    evidence:
      'docs/verification.md L22, reverse both min-inline-size overrides in src/app/(payload)/custom.scss.',
  },
  {
    suite: 'payment-pages',
    tag: 'L18',
    file: 'src/app/(frontend)/payment/qr/page.tsx',
    before: '<SubmitOrder label={`${airwallex',
    after: '<SubmitOrder primary label={`${airwallex',
    failure: '(Pay with Airwallex|Confirm demo payment) ¥',
    kind: 'historical',
    evidence:
      '6faf3c5:src/app/(frontend)/payment/qr/page.tsx passed primary to the payment action.',
  },
  {
    suite: 'commerce',
    tag: 'L18',
    file: commerce,
    before: 'await page.mouse.move(0, 0)',
    after: `await page.mouse.move(0, 0)
  await action.evaluate(button => {
    button.classList.add('primary')
    button.style.backgroundColor = 'var(--brand-8)'
  })`,
    failure: 'checkout button lost default background',
    kind: 'reconstruction',
    evidence:
      '6faf3c5:src/app/(frontend)/styles.css used the step accent for .btn.primary. L18 recreated using today’s step tint.',
  },
  ...staleTokens,
] satisfies Fault[]
