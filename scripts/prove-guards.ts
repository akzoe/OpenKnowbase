import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, globSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { withScratch } from './with-scratch'

type Fault = [suite: string, file: string, before: string, after: string, expected: RegExp]
const faults: Fault[] = [
  [
    'write-api',
    'src/packages/ingest/server.ts',
    'audience: data.audience',
    "audience: 'public'",
    /preserves the members audience/,
  ],
  [
    'architecture',
    '.dependency-cruiser.cjs',
    'tsPreCompilationDeps: true',
    'tsPreCompilationDeps: false',
    /checks real imports/,
  ],
  [
    'architecture',
    'src/packages/example/index.ts',
    'export function orderedIds',
    "export * from './lib/impl'\nexport function orderedIds",
    /keeps package entry points explicit/,
  ],
  [
    'domain-probes',
    'src/packages/identity/addresses.ts',
    '[1-9]\\d{0,14}',
    '[1-9]\\d*',
    /admin numeric boundaries/,
  ],
  ['hono', 'src/app/api/v2/[[...path]]/route.ts', ', handle as PATCH', '', /lists live method/],
  [
    'access',
    'src/packages/reading/detail.ts',
    'termsFor(base), self, requested, firstNote',
    'termsFor(base), self, requested: requested === memberNote ? undefined : requested, firstNote',
    /仅指定本库目录/,
  ],
  [
    'discovery',
    'src/app/(frontend)/page.tsx',
    'href={catalogLink(options)}>Reload',
    'href="/">Reload',
    /区分空目录和加载失败/,
  ],
  [
    'earnings',
    'src/packages/earnings/statement.ts',
    'WHERE t.throughEntry=?5 AND t.earned-t.paid=?6',
    'WHERE t.throughEntry=?5 AND t.earned-CASE WHEN EXISTS (SELECT 1 FROM lines WHERE gross<0) THEN 0 ELSE t.paid END=?6',
    /按分四舍五入，结算后退款/,
  ],
  [
    'reconciliation',
    'src/packages/reconciliation/report.ts',
    'const result = await db.batch(batch)',
    'batch.push(db.prepare("UPDATE payment_ledger SET updated_at=updated_at+1").bind())\n    const result = await db.batch(batch)',
    /keeps repeat runs separate/,
  ],
  [
    'monitoring',
    'scripts/ops-release.mjs',
    'Object.values(counts).every',
    'Object.values(counts).some',
    /单独出现/,
  ],
  ['monitoring', 'scripts/ops-release.mjs', 'token.length < 32', 'token.length < 31', /配置不符/],
  [
    'monitoring',
    'scripts/ops-release.mjs',
    'processed: count.max(4)',
    'processed: count.max(5)',
    /四单中有待处理项/,
  ],
]

type Case = { title: string; status: string; failureMessages: string[] }
const { values } = parseArgs({
  options: { write: { type: 'boolean' }, suite: { type: 'string' } },
})
assert(!values.write || values.suite === undefined, 'Choose --write or --suite')
const suite = values.write ? 'write-api' : values.suite
const selected = faults.filter(([name]) => suite === undefined || name === suite)
assert(selected.length, `Unknown guard suite: ${suite}`)
if (suite !== undefined) console.log('Focused guard check:', suite, selected.length, 'faults')
const suites = [...new Set(selected.map(([name]) => name))]
const testPath = (name: string) => `tests/int/${name}.int.spec.ts`

withScratch((root) => {
  for (const file of [
    'package.json',
    'tsconfig.json',
    'vitest.config.mts',
    'vitest.setup.ts',
    'wrangler.jsonc',
    '.dependency-cruiser.cjs',
    'src',
    'scripts',
    ...suites.map(testPath),
  ]) {
    cpSync(file, join(root, file), { recursive: true, filter: (path) => !/\.mdx?$/i.test(path) })
  }
  assert.deepEqual(globSync('**/*.{md,mdx}', { cwd: root }), [])
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir')

  function check(names: string[], expected?: RegExp) {
    const result = spawnSync(
      resolve('node_modules/.bin/vitest'),
      ['run', ...names.map(testPath), '--config', 'vitest.config.mts', '--reporter=json'],
      { cwd: root, encoding: 'utf8' },
    )
    if (result.error) throw result.error
    assert.equal(result.status, expected ? 1 : 0, result.stderr || result.stdout.slice(-800))
    const report = JSON.parse(result.stdout)
    assert.equal(report.testResults.length, names.length)
    const passed: string[] = []
    for (const name of names) {
      const suite = report.testResults.find(
        (s: { name: string }) => s.name === join(root, testPath(name)),
      )
      const cases: Case[] = suite.assertionResults
      assert.ok(cases.length > 0)
      assert.ok(cases.every((item) => item.status === 'passed' || item.status === 'failed'))
      const failed = cases.filter((item) => item.status === 'failed')
      if (expected) {
        const hit = failed.find((item) => expected.test(item.title))
        assert.ok(
          hit,
          `${name}: expected failure in ${expected}, got ${failed.map((item) => item.title)}`,
        )
        if (name !== 'architecture' && name !== 'domain-probes') {
          const property = failed.find((item) => /^\[[LH]\d+\]/.test(item.title))
          assert.ok(property, `${name}: no generated test caught the regression`)
          assert.match(property.failureMessages.join('\n'), /seed:/)
        }
        const examples = failed.filter((item) => !item.title.startsWith('[L'))
        if (name === 'reconciliation') {
          const rollback = examples.find((item) => item.title.startsWith('selects exactly the half-open payment and effective refund dates'))
          assert.ok(rollback, 'Index rollback must also catch the ledger mutation')
          assert.deepEqual(examples.map(item => item.title).sort(), [hit.title, rollback.title].sort())
          for (const item of examples) assert.match(item.failureMessages.join('\n'), /deeply equal/)
        } else if (name !== 'hono' && name !== 'monitoring') {
          assert.deepEqual(examples, [hit])
        }
        if (name === 'write-api') {
          assert.match(hit.failureMessages.join('\n'), /audience.*public[\s\S]*audience.*members/)
        }
        console.log(`${name}: ${failed.length} failed including ${hit.title}`)
      } else {
        assert.equal(failed.length, 0)
        passed.push(...cases.map((item) => name + ' ' + item.title))
      }
    }
    if (!expected) console.log(`${passed.length} passed without Markdown`)
    return passed.sort()
  }

  const baseline = check(suites)
  for (const [name, file, before, after, expected] of selected) {
    const path = join(root, file)
    const original = readFileSync(path, 'utf8')
    assert.equal(
      original.split(before).length,
      2,
      `Expected one mutation site in ${file}: ${before}`,
    )
    writeFileSync(path, original.replace(before, after))
    check([name], expected)
    writeFileSync(path, original)
  }
  assert.deepEqual(check(suites), baseline)
})
