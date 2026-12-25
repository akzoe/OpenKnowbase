import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, globSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import ts from 'typescript'
import { withScratch } from '../with-scratch'
import auth from './auth'
import forms from './forms'
import history from './history'
import infra from './infra'
import misc from './misc'
import opennext from './opennext'
import payments from './payments'
import reading from './reading'
import styles from './styles'
import type { Fault } from './types'

const faults: Fault[] = [
  ...forms,
  ...styles,
  ...misc,
  ...infra,
  ...opennext,
  ...auth,
  ...history,
  ...payments,
  ...reading,
]
const seed = 42101
const {
  values: { browser, tag },
} = parseArgs({
  options: { browser: { type: 'boolean', default: false }, tag: { type: 'string' } },
})
if (browser) {
  assert.equal(process.env.OKB_SANDBOX, '1')
  assert.equal(process.env.OKB_LOCAL, '1')
  assert.match(process.env.PLAYWRIGHT_BASE_URL ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
}
const read = (file: string) => readFileSync(file, 'utf8')
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const specs = globSync('tests/{int,history,e2e}/**/*.spec.ts')
  .sort()
  .flatMap((file) => {
    const source = read(file)
    if (!source.includes('fc.assert(')) return []
    const suite = basename(file).split('.')[0]
    const titles: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ['test', 'it'].includes(node.expression.getText())) {
        const [title, callback] = node.arguments
        if (callback?.getText().includes('fc.assert(')) {
          assert(ts.isStringLiteralLike(title) && /^\[[LH]\d+\]/.test(title.text), file)
          titles.push(title.text)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true))
    assert(titles.length, file)
    return titles.map((title) => ({ suite, file, title }))
  })
const cases = faults.map((fault) => {
  const matches = specs.filter(
    (s) =>
      s.suite === fault.suite &&
      s.title.includes('[' + fault.tag + ']') &&
      s.title.includes(fault.title ?? ''),
  )
  assert.equal(matches.length, 1, fault.evidence)
  return { fault, spec: matches[0] }
})
for (const spec of specs) {
  for (const [tag] of spec.title.matchAll(/\[[LH]\d+\]/g)) {
    assert(
      cases.some((c) => c.spec === spec && '[' + c.fault.tag + ']' === tag),
      spec.title,
    )
  }
}
const selected = cases.filter(
  ({ fault, spec }) =>
    browser === spec.file.includes('/e2e/') && (tag === undefined || fault.tag === tag),
)
assert(selected.length, `No ${browser ? 'browser' : 'local'} faults matched ${tag ?? 'any tag'}`)
const files = [...new Set(selected.map(({ spec }) => spec.file))].sort()

type Result = { title: string; status: string; message: string }
type Suite = {
  suites?: Suite[]
  specs: {
    title: string
    tests: { results: { status: string; errors: { message: string }[] }[] }[]
  }[]
}
function flatten(suite: Suite): Result[] {
  return [
    ...(suite.suites ?? []).flatMap(flatten),
    ...(suite.specs ?? []).flatMap((s) =>
      s.tests.flatMap((t) =>
        t.results.map((r) => ({
          title: s.title,
          status: r.status,
          message: r.errors.map((e) => e.message).join('\n'),
        })),
      ),
    ),
  ]
}

const records: object[] = []
let failed = 0
withScratch((root) => {
  for (const file of [
    'public',
    'src',
    'scripts',
    'tests',
    'docs',
    'README.md',
    'package.json',
    'tsconfig.json',
    'vitest.config.mts',
    'vitest.setup.ts',
    'playwright.config.ts',
    'next.config.ts',
    'wrangler.jsonc',
    'patches',
    '.dependency-cruiser.cjs',
  ]) {
    cpSync(file, join(root, file), { recursive: true })
  }
  if (!browser) {
    for (const name of ['payload', '@opennextjs/cloudflare']) {
      const pkg = realpathSync('node_modules/' + name)
      const dest = join(root, 'node_modules', name)
      cpSync(pkg, dest, { recursive: true, filter: (p) => basename(p) !== 'node_modules' })
      symlinkSync(
        resolve(pkg, name === 'payload' ? '..' : '../..'),
        join(dest, 'node_modules'),
        'dir',
      )
    }
  }
  for (const file of files) {
    const path = join(root, file)
    const marker = "import * as fc from 'fast-check'"
    assert(read(path).includes(marker))
    writeFileSync(
      path,
      read(path).replace(
        marker,
        marker +
          '\nfc.configureGlobal({seed:' +
          seed +
          ',endOnFailure:true,noDefaultPlugins:true,plugins:[fc.defaultReporter({includeErrorInReport:true})]})',
      ),
    )
  }
  function run(file: string, title?: string) {
    const pattern = title
      ? '^.*' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'
      : '\\[[LH]\\d+\\]'
    const args = browser
      ? ['test', file, '--grep', pattern, '--reporter=json']
      : [
          'run',
          file,
          '--config',
          file.includes('/history/') ? 'tests/history/vitest.config.mts' : 'vitest.config.mts',
          '-t',
          pattern,
          '--reporter=json',
        ]
    const result = spawnSync(
      resolve('node_modules/.bin', browser ? 'playwright' : 'vitest'),
      args,
      { cwd: root, encoding: 'utf8', maxBuffer: 8e6, timeout: 240000 },
    )
    if (result.error) throw result.error
    const context = file + ' ' + (title ?? 'baseline')
    const diagnostics = [context, result.stderr.slice(-350), result.stdout.slice(-500)].join('\n')
    assert(result.stdout.trim(), diagnostics)
    const data = JSON.parse(result.stdout)
    const rows: Result[] = browser
      ? flatten(data)
      : data.testResults.flatMap(
          (s: {
            assertionResults: { title: string; status: string; failureMessages: string[] }[]
          }) =>
            s.assertionResults.map((r) => ({
              title: r.title,
              status: r.status,
              message: r.failureMessages.join('\n'),
            })),
        )
    const active = rows.filter((r) => ['passed', 'failed'].includes(r.status))
    const failures = active
      .filter((r) => r.status === 'failed')
      .map((r) => r.title + ': ' + stripVTControlCharacters(r.message).slice(0, 600))
    assert.equal(result.status, title ? 1 : 0, [diagnostics, ...failures].join('\n'))
    assert.deepEqual(
      active.map((r) => r.title).sort(),
      title
        ? [title]
        : specs
            .filter((s) => s.file === file)
            .map((s) => s.title)
            .sort(),
    )
    assert(active.every((r) => r.status === (title ? 'failed' : 'passed')))
    return stripVTControlCharacters(active[0].message)
  }
  for (const file of files) {
    console.log(file)
    run(file)
    for (const { fault, spec } of selected.filter((c) => c.spec.file === file)) {
      const originals = new Map<string, string>()
      try {
        const edits = [fault, ...(fault.edits ?? [])].map(({ file, before, after }) => {
          const path = realpathSync(join(root, file))
          assert(path.startsWith(root + sep))
          const input = read(path)
          if (!originals.has(path)) originals.set(path, input)
          assert.equal(
            input.split(before).length,
            2,
            file + ' expected unique edit ' + before.slice(0, 60),
          )
          const output = input.replace(before, () => after)
          assert.notEqual(input, output)
          writeFileSync(path, output)
          return { file, fixed: digest(input), faulty: digest(output) }
        })
        const message = run(file, spec.title)
        const path = message.match(new RegExp('seed: ' + seed + ', path: "([0-9:]+)"'))?.[1]
        const cause = message.split('Shrunk 0 time(s)')[1]?.split(/\n\s+at /)[0] ?? ''
        const hit = cause.match(new RegExp(fault.failure, 's'))
        const example = message.match(/Counterexample: (.*)/)?.[1]
        if (!path || !hit || !example) throw Error('Unexpected failure ' + message.slice(0, 850))
        records.push({
          test: file,
          title: spec.title,
          tag: fault.tag,
          kind: fault.kind,
          evidence: fault.evidence,
          edits,
          path,
          counterexample: example,
          observed: hit[0]
            .replaceAll(root, '<scratch>')
            .replace(/open-next-\w{6}\//g, 'open-next-*/')
            .slice(0, 180),
          testHash: digest(read(spec.file)),
        })
        console.log('  caught', fault.tag, path, fault.kind)
      } catch (error) {
        failed++
        console.error(fault.evidence, String(error).slice(0, 1100))
      } finally {
        for (const [path, original] of originals) writeFileSync(path, original)
      }
    }
    run(file)
  }
})
assert.equal(failed, 0)
assert.equal(records.length, selected.length)
if (tag !== undefined) {
  console.log(records.length, 'verified for', tag, '(focused run, audit unchanged)')
} else {
  const output = 'audit/property-proof-' + (browser ? 'browser' : 'local') + '.json'
  writeFileSync(
    output,
    JSON.stringify({ seed, baseline: 'passed', restored: 'passed', records }, null, 2) + '\n',
  )
  console.log(records.length, 'verified', output)
}
