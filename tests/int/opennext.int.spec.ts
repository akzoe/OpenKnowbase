import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import * as fc from 'fast-check'
import { expect, it } from 'vitest'

// The package exports its public API only. Exercise the installed, patched CLI transforms.
const load = createRequire(import.meta.url)
const plugins = resolve(
  dirname(load.resolve('@opennextjs/cloudflare')),
  '../cli/build/patches/plugins',
)
type Transform = { callback(input: { contents: string }): Promise<string> }
const updater = { updateContent: (_: string, [transform]: Transform[]) => transform }
const { inlineLoadManifest } = load(join(plugins, 'load-manifest.js'))
const { patchNextServer } = load(join(plugins, 'next-server.js'))

it('[H2] Worker loadManifest embeds preview props without runtime file access', async () => {
  mkdirSync('tmp', { recursive: true })
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.uuid(), { maxLength: 3 }),
      fc.uuid(),
      fc.string(),
      async (segments, previewModeId, key) => {
        const outputDir = mkdtempSync(resolve('tmp/open-next-'))
        try {
          const directory = join(outputDir, 'server-functions/default', '.next', ...segments)
          mkdirSync(directory, { recursive: true })
          const file = join(directory, 'preview-props.json')
          const props = { previewModeId, previewModeSigningKey: key }
          writeFileSync(file, JSON.stringify(props))
          const transform: Transform = inlineLoadManifest(updater, {
            outputDir,
            monorepoRoot: '.',
            appBuildOutputPath: '.',
          })
          const source = await transform.callback({
            contents: 'function loadManifest(path, options) { throw Error("runtime file read") }',
          })
          const read = runInNewContext(source + '\nloadManifest', {})
          expect(read(file)).toEqual(props)
          expect(() => read(file + '.other')).toThrow()
        } finally {
          rmSync(outputDir, { recursive: true, force: true })
        }
      },
    ),
    { numRuns: 12, examples: [[[], 'root', 'test']] },
  )
})

it('[H2] Worker cache registration returns before the Node-only initializer', async () => {
  await fc.assert(
    fc.asyncProperty(fc.uuid(), fc.boolean(), async (app, legacy) => {
      const outputDir = resolve('tmp', app)
      const transform: Transform = patchNextServer(updater, {
        outputDir,
        monorepoRoot: '.',
        appBuildOutputPath: app,
      })
      const declaration = legacy
        ? 'const { cacheHandlers } = this.nextConfig.experimental;'
        : 'const { cacheMaxMemorySize, cacheHandlers } = this.nextConfig;'
      const source = await transform.callback({
        contents: `class Server {
        getBuildId() {}
        async loadCustomCacheHandlers() {
          ${declaration}
          throw Error("Node cache initializer ran")
        }
      }`,
      })
      const handler = {}
      const { register, handlers } = runInNewContext(
        source +
          `
      ({register: () => new Server().loadCustomCacheHandlers(),
        handlers: () => globalThis[Symbol.for('@next/cache-handlers-map')]})`,
        {
          require: (path: string) => {
            expect(path).toBe(
              join(outputDir, 'server-functions/default', app, 'composable-cache.cjs'),
            )
            return { default: handler }
          },
        },
      )
      await register()
      expect(handlers().get('default')).toBe(handler)
      expect(handlers().get('remote')).toBe(handler)
    }),
    { numRuns: 10 },
  )
})
