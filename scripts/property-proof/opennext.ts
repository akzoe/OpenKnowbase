import type { Fault } from './types'

const plugins = 'node_modules/@opennextjs/cloudflare/dist/cli/build/patches/plugins'
const patch = '8b42586:patches/@opennextjs__cloudflare@1.20.1.patch'

export default [
  {
    suite: 'opennext',
    tag: 'H2',
    title: 'Worker loadManifest',
    file: `${plugins}/load-manifest.js`,
    before: 'prefetch-hints,preview-props}.json',
    after: 'prefetch-hints}.json',
    failure: 'Unexpected loadManifest\\(.*preview-props\\.json\\) call!',
    kind: 'historical',
    evidence: `${patch} restores the original manifest glob when its first hunk is reversed.`,
  },
  {
    suite: 'opennext',
    tag: 'H2',
    title: 'Worker cache registration',
    file: `${plugins}/next-server.js`,
    before: '  return;\n',
    after: '',
    failure: 'Node cache initializer ran',
    kind: 'historical',
    evidence: `${patch} restores the original cache initializer fallthrough when its second hunk is reversed.`,
  },
] satisfies Fault[]
