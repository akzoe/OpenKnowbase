import { execFileSync } from 'node:child_process'
import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { withScratch } from '../../scripts/with-scratch'
import ts from 'typescript'
import { expect, it } from 'vitest'

function wildcardExports(path: string, text: string) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest)
  return source.statements
    .filter(
      (node) =>
        ts.isExportDeclaration(node) &&
        (!node.exportClause || ts.isNamespaceExport(node.exportClause)),
    )
    .map((node) => `${path}: ${node.getText(source)}`)
}

it('keeps package entry points explicit', () => {
  expect(wildcardExports('index.ts', "export { api } from './lib'")).toEqual([])
  expect(
    wildcardExports('index.ts', "export * from './lib'; export type * from './types'"),
  ).toHaveLength(2)
  const entries = globSync('src/packages/*/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}')
  expect(entries.length).toBeGreaterThan(0)
  expect(entries.flatMap((path) => wildcardExports(path, readFileSync(path, 'utf8')))).toEqual([])
})

it('checks real imports against the package boundaries', () => {
  withScratch((cwd) => {
    copyFileSync('tsconfig.json', join(cwd, 'tsconfig.json'))
    const files = {
      'src/packages/a/index.ts': "export { api } from './lib/impl'",
      'src/packages/a/lib/impl.ts': 'export const api = 1',
      'src/packages/a/tests/fixture.ts': 'export const sample = 2',
      'src/packages/a/tests/public.test.ts': "import '..'; import './fixture'",
      'src/packages/b/public.ts': "import '../a'",
      'src/app/page.ts': "import '@/packages/a'",
      'src/packages/storage/server.ts': 'export const db = 1',

      'scripts/direct.ts': "import '@/packages/a/lib/impl'",
      'src/packages/b/direct.ts': "import('../a/lib/impl')",
      'src/packages/a/tests/direct.test.ts': "import '../lib/impl'",
      'src/packages/a/production.ts': "import './tests/fixture'",
      'src/packages/a/first.ts': "import type { B } from './second'; export type A = B[]",
      'src/packages/a/second.ts': "import type { A } from './first'; export type B = A[]",
      'src/packages/a/route.ts': "import '@/app/page'",
      'src/app/db.ts': "import '@/packages/storage/server'",
      'src/packages/http/db.ts': "import '../storage/server'",
    }
    for (const [file, contents] of Object.entries(files)) {
      const path = join(cwd, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, contents)
    }
    const report = execFileSync(
      resolve('node_modules/.bin/depcruise'),
      ['-c', resolve('.dependency-cruiser.cjs'), '-T', 'json', 'src', 'scripts'],
      { cwd, encoding: 'utf8' },
    )
    const { modules, summary } = JSON.parse(report)
    expect(modules.map((mod: { source: string }) => mod.source).sort()).toEqual(
      Object.keys(files).sort(),
    )
    const violations = summary.violations.map(
      ({ from, rule }: { from: string; rule: { name: string } }) => `${rule.name} ${from}`,
    )
    expect(violations.sort()).toEqual(
      [
        'entrypoint-boundary-from-app scripts/direct.ts',
        'entrypoint-boundary-across-packages src/packages/b/direct.ts',
        'tests-through-entrypoints src/packages/a/tests/direct.test.ts',
        'tests-folder-is-private src/packages/a/production.ts',
        'no-circular src/packages/a/first.ts',
        'packages-independent-of-routes src/packages/a/route.ts',
        'app-through-domain src/app/db.ts',
        'app-through-domain src/packages/http/db.ts',
      ].sort(),
    )
  })
})
