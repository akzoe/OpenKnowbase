import type { Fault } from './types'

export default [
  {
    suite: 'infrastructure',
    tag: 'L6',
    file: 'next.config.ts',
    before: 'experimental: { globalNotFound: true, cpus: 1 }',
    after: 'experimental: { globalNotFound: true }',
    failure: 'D1 build worker count: expected [0-9]+ to be 1',
    kind: 'historical',
    evidence: '87fbb3e^:next.config.ts left the worker count to Next.',
  },
  {
    suite: 'infrastructure',
    tag: 'L8',
    file: 'scripts/wf-ubuntu.sh',
    before: 'Dockerfile.wf|AGENTS.md|README.md|project-context.md|preferences.md|docs/*.md)',
    after: 'Dockerfile.wf)',
    failure: 'maintenance snapshot paths: expected .*dependency-cruiser.* to deeply equal',
    kind: 'historical',
    evidence: 'ef092fc^:scripts/wf-ubuntu.sh ended the snapshot allowlist at Dockerfile.wf.',
  },
  {
    suite: 'infrastructure',
    tag: 'L13',
    file: 'scripts/wf-ubuntu.sh',
    before: 'hostname wf-ubuntu-node',
    after: 'hostname 192.168.2.56',
    failure: 'Unexpected SSH configuration for wf-ubuntu',
    kind: 'historical',
    evidence:
      '6faf3c5^:scripts/wf-ubuntu.sh expected a fixed LAN hostname. Only that field is reverted.',
  },
  {
    suite: 'infrastructure',
    tag: 'L14',
    file: 'src/packages/storage/bindings.ts',
    before: `  if (remoteMigration) return createContext()
  // Next can load this config in multiple bundles. A second local workerd can lock the same SQLite file.
  const local = globalThis as typeof globalThis & { openKnowbaseLocalContext?: Promise<CloudflareContext> }
  return local.openKnowbaseLocalContext ??= createContext()
}

function createContext(): Promise<CloudflareContext> {
`,
    after: '',
    failure: 'D1 binding identity: expected .* to be .*',
    kind: 'historical',
    evidence: '6faf3c5^:src/payload.config.ts created a fresh Wrangler proxy for every bundle.',
  },
  {
    suite: 'infrastructure',
    tag: 'H3',
    file: 'src/payload.config.ts',
    before: '  auth: { passwordHashIterations: 100000 },\n',
    after: '',
    failure: 'expected 600000 to be 100000',
    kind: 'historical',
    evidence:
      '8b42586^:src/payload.config.ts omitted auth, leaving Payload’s 600000 iteration default.',
  },
] satisfies Fault[]
