import type { Fault } from './types'

const file = 'tests/history/staging.int.spec.ts'
const suite = 'staging'

export default [
  {
    suite,
    file,
    tag: 'L19',
    before: 'const preflightSource = source',
    after: `const preflightSource = execFileSync('git', ['--no-replace-objects', 'show', '437dedff578d06c28be2c44d5cb2d245e1c08dff:scripts/staging-init.mjs'], { encoding: 'utf8' })`,
    failure: 'staging preflight must reach a bounded D1 read: expected .*blocked on remote binding',
    kind: 'historical',
    evidence:
      '437dedf:scripts/staging-init.mjs main awaits a remote proxy. The VM simulates the observed unresolved binding and intercepts all CLI calls.',
  },
  {
    suite,
    file,
    tag: 'L19',
    before: 'const body = source.match',
    after: `const body = source.replace(/^    if \\(i === 0\\) quoted.*$/m, '').match`,
    failure: 'promise resolved .* instead of rejecting',
    kind: 'control',
    evidence:
      'Remove the in-batch empty database check in 93cf76b:scripts/staging-init.mjs. This is a concurrency control, separate from the proxy stall.',
  },
  {
    suite,
    file,
    tag: 'L20',
    before: String.raw`body.replace(/^export /gm, '') + '\n({initializeFixtures, importFixtures})'`,
    after: String.raw`(() => {
      const original = execFileSync('git', ['--no-replace-objects', 'show', '1a7c4efd48a414388b22e5cc96c7e981c270dd72:scripts/staging-init.mjs'], { encoding: 'utf8' })
      const d1 = original.match(/^  function d1[\s\S]+?^  \}/m)?.[0]
      const verify = original.match(/^        const result = d1.*\n        if .*$/m)?.[0]
      if (!d1 || !verify) throw Error('Missing historical file parser')
      return body.slice(0, body.indexOf('export function importFixtures')).replace(/^export /gm, '') +
        '\nfunction importFixtures(run, file) { const cli = "", configPath = "", execFileSync = (_, argv) => run(...argv.slice(1, -3))\n' +
        d1 + '\n' + verify + '\n}\n({initializeFixtures, importFixtures})'
    })()`,
    failure: 'Unexpected token .*├',
    kind: 'historical',
    evidence:
      '1a7c4ef:scripts/staging-init.mjs d1 and its file result check run verbatim with the same simulated CLI stdout, including upload progress.',
  },
] satisfies Fault[]
