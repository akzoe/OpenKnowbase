import type { Fault } from './types'

const monitor = {
  suite: 'monitoring',
  tag: 'H5',
  file: 'scripts/ops-release.mjs',
  kind: 'control',
} as const
const batch = {
  ...monitor,
  title: 'compensation requires',
  failure: 'promise resolved .* instead of rejecting',
}
export default [
  {
    suite: 'maintenance',
    tag: 'L3',
    file: 'package.json',
    before: 'pnpm migrate && pnpm seed && pnpm dev',
    after: 'pnpm migrate ; pnpm seed ; pnpm dev',
    failure: 'expected [+]?0 to be 1',
    kind: 'control',
    evidence:
      'L3 was a manual setup gap. Continue past a failed migration to simulate false success.',
  },
  {
    suite: 'maintenance',
    tag: 'L4',
    file: 'tests/int/maintenance.int.spec.ts',
    before: 'const text = withoutFences(markdown)',
    after: 'const text = markdown',
    failure: 'fenced example must not count as a live link',
    kind: 'control',
    evidence: 'L4 was a manual review gap. Let the link scanner consume fenced examples.',
  },
  {
    suite: 'maintenance',
    tag: 'L5',
    file: 'scripts/with-scratch.ts',
    before: 'try {\n    run(directory)\n  } finally {',
    after: 'run(directory)\n  {',
    failure: 'expected true to be false',
    kind: 'control',
    evidence: 'L5 was manual cleanup. Skip scratch cleanup when work throws.',
  },
  {
    suite: 'hono',
    tag: 'L31',
    file: 'src/app/api/v2/[[...path]]/route.ts',
    before: ', handle as PATCH',
    after: '',
    failure: 'PATCH',
    kind: 'control',
    evidence: 'L31 missing Next method export from the documented guard experiment.',
  },
  {
    ...monitor,
    title: 'any positive',
    before: 'Object.values(counts).every',
    after: 'Object.values(counts).some',
    failure: 'positive monitor count must block clean status',
    evidence: 'H5 monitoring guard experiment, allow one zero to mask an alert.',
  },
  {
    ...batch,
    before: 'token.length < 32',
    after: 'token.length < 31',
    evidence: 'H5 monitoring guard experiment, accept a 31-character token.',
  },
  {
    ...batch,
    before: 'processed: count.max(4)',
    after: 'processed: count.max(5)',
    evidence: 'H5 monitoring guard experiment, accept five items.',
  },
] satisfies Fault[]
