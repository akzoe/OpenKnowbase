import { readFileSync } from 'node:fs'
import type { Fault } from './types'

// Reverse the only hunk in the pinned patch, including its unchanged context.
const patch = readFileSync('patches/payload@3.96.0.patch', 'utf8')
const [, hunk, extra] = patch.split(/^@@ .*@@.*\n/m)
if (!hunk || extra !== undefined) throw new Error('Expected a single Payload login patch hunk')
const side = (marker: '+' | '-') =>
  hunk
    .split('\n')
    .filter((line) => line.startsWith(' ') || line.startsWith(marker))
    .map((line) => line.slice(1))
    .join('\n')

export default [
  {
    suite: 'loginAttempts',
    tag: 'L1',
    file: 'node_modules/payload/dist/auth/strategies/local/incrementLoginAttempts.js',
    before: side('+'),
    after: side('-'),
    failure: 'expected [0-9]+ to be [0-9]+',
    kind: 'historical',
    evidence:
      '2e042e1:patches/payload@3.96.0.patch reversed to blob 751773126a563b84951b183620552d99dc0139d8. Session cleanup wrote the stale user snapshot.',
  },
  {
    suite: 'identity',
    tag: 'L30',
    file: 'src/packages/identity/addresses.ts',
    before: '  /^\\/admin\\/kbs\\/(?:new|[1-9]\\d{0,14})$/,\n',
    after: '',
    failure: 'expected .*admin/kbs.* to be .*admin/kbs/new',
    kind: 'historical',
    evidence: 'b81c057^:src/lib/identity.ts omitted both KB detail and creation destinations.',
  },
  {
    suite: 'account',
    tag: 'H1',
    file: 'src/packages/payments/check.ts',
    before: `    if (uncertain || (order.status === 'paid' && order.provider !== 'sandbox' && (!order.startsAt || !order.endsAt))) {
      return orderResponse({ error: 'Couldn’t confirm payment or reading access. Check again later.' }, 503)
    }
`,
    after: '',
    failure: 'expected 200 to be 503',
    kind: 'historical',
    evidence:
      '6faf3c5^:src/app/(frontend)/api/knowledge-base-products/orders/status/route.ts returned completed for paid orders missing grant dates. Only the missing guard is replayed.',
  },
  {
    suite: 'account',
    tag: 'H1',
    file: 'tests/int/account.int.spec.ts',
    before: "const receipt = { status: 'paid', provider, baseId }",
    after:
      "const receipt = { status: 'paid', ...(provider === 'sandbox' ? {} : { provider }), baseId }",
    failure: 'expected .*error.* to deeply equal .*completed',
    kind: 'reconstruction',
    evidence:
      '6faf3c5^:tests/int/account.int.spec.ts omitted provider on the mock expected to complete without a grant. Recreate the incomplete sandbox fixture without changing expectations.',
  },
] satisfies Fault[]
