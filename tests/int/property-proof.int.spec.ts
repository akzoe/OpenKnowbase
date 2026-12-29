import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { withScratch } from '../../scripts/with-scratch'

it('runs a selected fault without replacing complete evidence and rejects unknown tags', () => {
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
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir')
    mkdirSync(join(root, 'audit'))
    const local = join(root, 'audit/property-proof-local.json')
    const browser = join(root, 'audit/property-proof-browser.json')
    writeFileSync(local, 'existing local evidence\n')
    writeFileSync(browser, 'existing browser evidence\n')
    const run = (tag: string) =>
      spawnSync(resolve('node_modules/.bin/tsx'), ['scripts/property-proof/run.ts', '--tag', tag], {
        cwd: root, encoding: 'utf8', timeout: 60000,
      })

    const focused = run('L3')
    expect(focused.status, focused.stderr).toBe(0)
    expect(focused.stdout).toContain('1 verified for L3 (focused run, audit unchanged)')
    const unmatched = run('L999999')
    expect(unmatched.status).not.toBe(0)
    expect(unmatched.stderr).toContain('No local faults matched L999999')
    expect(readFileSync(local, 'utf8')).toBe('existing local evidence\n')
    expect(readFileSync(browser, 'utf8')).toBe('existing browser evidence\n')
  })
}, 90000)
