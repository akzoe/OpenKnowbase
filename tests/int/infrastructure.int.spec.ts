import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import * as fc from 'fast-check'
import { afterEach, expect, it, vi } from 'vitest'
import config from '../../next.config'
import { withScratch } from '../../scripts/with-scratch'

const ubuntu = readFileSync('scripts/wf-ubuntu.sh', 'utf8')

it('[L6] the Next production build uses one worker regardless of host capacity or page count', async () => {
  // Next's build scheduler is private. Exercise the installed function without starting a build.
  const build = readFileSync(
    createRequire(import.meta.url).resolve('next/dist/build/index.js'),
    'utf8',
  )
  const scheduler = build.match(/^function getNumberOfWorkers\([^]*?^}/m)?.[0]
  if (!scheduler) throw new Error('Review the installed Next build scheduler')
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 128 }),
      fc.integer({ min: 0, max: 50000 }),
      (cpus, pages) => {
        const getWorkers = runInNewContext('(' + scheduler + ')', {
          _configshared: { defaultConfig: { experimental: { cpus } } },
        })
        const effective = { experimental: { cpus, ...config.experimental } }
        expect(getWorkers(effective, pages), 'D1 build worker count').toBe(1)
        expect(getWorkers(effective)).toBe(1)
      },
    ),
    { examples: [[9, 1000]] },
  )
})

it('[L8] snapshot selection preserves maintenance documents and excludes missing, linked and private files', async () => {
  const filter = ubuntu.match(
    /git ls-files [^\n]*\| (while IFS=[^]*?^done) \| COPYFILE_DISABLE/m,
  )?.[1]
  if (!filter) throw new Error('Snapshot filter not found')
  const segment = fc.string({
    unit: fc.constantFrom('a', '1', ' ', '中', '-', '(', ')', '\n'),
    minLength: 1,
    maxLength: 15,
  })
  await fc.assert(
    fc.property(fc.array(segment, { minLength: 1, maxLength: 8 }), (names) => {
      withScratch((cwd) => {
        const docs = [
          'AGENTS.md',
          'README.md',
          'preferences.md',
          '.dependency-cruiser.cjs',
          ...names.map((name, i) => `docs/${i}-${name}.md`),
        ]
        const excluded = [
          'docs/.private.md',
          'docs/credentials.md',
          'src/token.key',
          'src/.env',
          'src/node_modules/a.ts',
          'tmp/notes.md',
        ]
        for (const path of [...docs, ...excluded]) {
          mkdirSync(dirname(join(cwd, path)), { recursive: true })
          writeFileSync(join(cwd, path), 'fixture')
        }
        symlinkSync('../README.md', join(cwd, 'docs/link.md'))
        const input = [...docs, ...excluded, 'docs/link.md', 'docs/removed.md'].join('\0') + '\0'
        const result = spawnSync('/usr/bin/env', ['-i', 'PATH=', '/bin/bash', '-ec', filter], {
          cwd,
          input,
          encoding: 'utf8',
        })
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout.split('\0').filter(Boolean), 'maintenance snapshot paths').toEqual(
          docs.map((doc) => './' + doc),
        )
      })
    }),
    { numRuns: 15 },
  )
})

it('[L13] the stable SSH alias tolerates unrelated settings but rejects any host or identity mismatch', async () => {
  const rules = ubuntu.match(/^options=\([^]*?(?=^case "\$mode")/m)?.[0]
  if (!rules) throw new Error('Host verification not found')
  const config = [
    'user wf-ubuntu',
    'hostname wf-ubuntu-node',
    'port 22',
    'proxyusefdpass yes',
    'hostkeyalgorithms ssh-ed25519',
    'hostkeyalias wf-ubuntu-node',
    'identityfile ~/.ssh/wf-ubuntu',
  ]
  const identity = ['wf-ubuntu', 'wf-ubuntu']
  const harness = `
    PATH=''
    awk() { /usr/bin/awk "$@"; }
    ssh() {
      if [[ "$*" == '-T -G wf-ubuntu' ]]; then printf '%s\\n' "$SSH_CONFIG"; return; fi
      [[ "$*" == *'StrictHostKeyChecking=yes'*' wf-ubuntu whoami && hostname' ]] || exit 2
      printf '%s\\n' "$IDENTITY"
    }
    ${rules.replaceAll('/usr/bin/ssh', 'ssh')}
  `
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 65535 }),
      fc.integer({ min: 0, max: 8 }),
      (value, index) => {
        function run(change: boolean) {
          const lines = [...config, ...identity]
          if (change) lines[index] += '-' + value
          return spawnSync(
            '/usr/bin/env',
            [
              '-i',
              'SSH_CONFIG=connecttimeout ' + value + '\n' + lines.slice(0, 7).join('\n'),
              'IDENTITY=' + lines.slice(7).join('\n'),
              '/bin/bash',
              '-ec',
              harness,
            ],
            { encoding: 'utf8' },
          )
        }
        const valid = run(false)
        expect(valid.status, valid.stderr).toBe(0)
        expect(run(true).status).toBe(1)
      },
    ),
    { numRuns: 12, examples: config.concat(identity).map((_, i): [number, number] => [22, i]) },
  )
})

const cloud = vi.hoisted(() => ({
  native: { env: { D1: {}, R2: {} } },
  proxy: vi.fn(async () => ({ env: { D1: {}, R2: {} } })),
}))
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => cloud.native }))
vi.mock('wrangler', () => ({ getPlatformProxy: cloud.proxy }))
vi.mock('payload', async () => {
  const { addDefaultsToConfig } = await import('../../node_modules/payload/dist/config/defaults.js')
  return { buildConfig: addDefaultsToConfig }
})
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sqliteD1Adapter: () => ({}) }))
vi.mock('@payloadcms/storage-r2', () => ({ r2Storage: () => ({}) }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function loadBundle(runtime: 'build' | 'worker' | 'local') {
  vi.stubEnv('OKB_LOCAL', runtime === 'local' ? '1' : '')
  vi.stubEnv('OKB_REMOTE_MIGRATE', '')
  vi.stubGlobal('navigator', { userAgent: runtime === 'worker' ? 'Cloudflare-Workers' : 'Node.js' })
  vi.resetModules()
  return import('../../src/payload.config')
}

it('[L14] independent route bundles reuse one local D1/R2 pair without sharing native Worker bindings', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.constantFrom('build', 'local', 'worker'), { minLength: 1, maxLength: 7 }),
      async (runtimes) => {
        vi.stubGlobal('openKnowbaseLocalContext', undefined)
        cloud.proxy.mockClear()
        const first = await loadBundle('local')
        for (const runtime of [...runtimes, 'worker', 'build'] as const) {
          const bundle = await loadBundle(runtime)
          expect(bundle.d1, 'D1 binding identity').toBe(
            runtime === 'worker' ? cloud.native.env.D1 : first.d1,
          )
          expect(bundle.r2).toBe(runtime === 'worker' ? cloud.native.env.R2 : first.r2)
        }
        expect(cloud.proxy).toHaveBeenCalledExactlyOnceWith({
          environment: undefined,
          remoteBindings: false,
        })
        expect(first.d1).not.toBe(cloud.native.env.D1)
      },
    ),
    { numRuns: 8 },
  )
})

it('[H3] Payload round-trips generated credentials with Worker-compatible PBKDF2 iterations', async () => {
  const { generatePasswordSaltHash, getPasswordHashParameters } =
    await import('../../node_modules/payload/dist/auth/strategies/local/generatePasswordSaltHash.js')
  const { authenticateLocalStrategy } =
    await import('../../node_modules/payload/dist/auth/strategies/local/authenticate.js')
  const { auth } = await (await loadBundle('worker')).default
  type Args = Parameters<typeof generatePasswordSaltHash>[0]
  await fc.assert(
    fc.asyncProperty(fc.string({ minLength: 12, maxLength: 50 }), async (password) => {
      const { hash, salt } = await generatePasswordSaltHash({
        password,
        isPasswordAuthenticated: true,
        collection: { slug: 'users' } as Args['collection'],
        req: { payload: { config: { auth } } } as Args['req'],
      })
      expect(getPasswordHashParameters(hash).iterations).toBe(100000)
      const args = {
        doc: { id: 1, hash, salt },
        passwordHashIterations: auth.passwordHashIterations,
      }
      expect(await authenticateLocalStrategy({ ...args, password })).toEqual({
        doc: args.doc,
        shouldUpdatePasswordHash: false,
      })
      expect(await authenticateLocalStrategy({ ...args, password: password + '!' })).toBeNull()
    }),
    { numRuns: 5 },
  )
})
