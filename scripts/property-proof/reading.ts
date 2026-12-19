import type { Fault } from './types'

const home = 'src/app/(frontend)/page.tsx'
const operations = 'src/packages/operations/http.ts'

export default [
  {
    suite: 'write-api',
    tag: 'L2',
    file: 'src/packages/ingest/server.ts',
    before: 'audience: data.audience',
    after: "audience: 'public'",
    failure: 'persisted note audience',
    kind: 'control',
    evidence:
      'L2 in docs/verification.md deliberately stored public while returning the requested audience.',
  },
  {
    suite: 'discovery',
    tag: 'L17',
    file: home,
    before: "hasUndisplayedMatches ? 'Showing' : 'Total'",
    after: "hasMore ? 'Showing' : 'Total'",
    failure: 'Showing 300',
    kind: 'historical',
    evidence:
      '437dedf^:src/app/(frontend)/page.tsx used hasMore for the count prefix. Keep the current translation.',
  },
  {
    suite: 'access',
    tag: 'L24',
    file: 'src/app/(frontend)/kb-profile/[id]/page.tsx',
    before: "{requested ? 'Continue reading' : 'Start reading'}",
    after: 'Continue reading',
    failure: 'Start reading',
    kind: 'historical',
    evidence:
      '83fa64f^:src/app/(frontend)/kb-profile/[id]/page.tsx always rendered 继续阅读. Keep the current translation.',
  },
  {
    suite: 'discovery',
    tag: 'L25',
    file: home,
    before: "href={isCreator ? '/creator-dashboard' : '/creator-onboarding'}",
    after: 'href="/creator-onboarding"',
    failure: 'creator-dashboard',
    kind: 'historical',
    evidence:
      '83fa64f^:src/app/(frontend)/page.tsx hardcoded the onboarding href at every creator entry.',
  },
  {
    suite: 'discovery',
    tag: 'L26',
    file: home,
    before: `: category
                ? 'This category is unavailable. Clear filters to see all knowledge bases.'
                : 'Try a shorter search or browse all knowledge bases.'`,
    after: ": 'Try a shorter search or browse all knowledge bases.'",
    failure: 'This category is unavailable',
    kind: 'historical',
    evidence:
      '83fa64f^:src/app/(frontend)/page.tsx fell through to shorter keyword advice. Keep the current translation.',
  },
  {
    suite: 'access',
    tag: 'L27',
    file: 'src/packages/reading/note.ts',
    before: "${neighbor('next')}",
    after: `
      SELECT id FROM notes
      WHERE base_id = current.base_id AND status = 'published' AND restricted = 0
        AND (position, id) > (current.position, current.id)
      ORDER BY position, id LIMIT 1
    `,
    failure: 'next note in section order',
    kind: 'reconstruction',
    evidence:
      'L27 in docs/verification.md describes a partial migration. Restore only the next query from 9aa5e09:src/lib/reading.ts.',
  },
  {
    suite: 'admin-kbs',
    tag: 'L29',
    file: operations,
    before: 'COUNT(archived_at) AS archived',
    after: '0 AS archived',
    failure: 'archive count after toggle',
    kind: 'historical',
    evidence: '9aa5e09:src/lib/admin-api.ts returned a constant archive count.',
  },
  {
    suite: 'admin-kbs',
    tag: 'L29',
    file: operations,
    before: 'archived_at IS NULL AND effective_version_id IS NOT NULL AND restricted = 0',
    after: 'effective_version_id IS NOT NULL AND restricted = 0',
    failure: 'public count after toggle',
    kind: 'historical',
    evidence:
      '9aa5e09:src/lib/admin-api.ts used this public predicate for both rows and statistics.',
  },
  {
    suite: 'access',
    tag: 'L32',
    file: 'src/packages/reading/detail.ts',
    before: 'termsFor(base), self, requested, firstNote',
    after:
      'termsFor(base), self, requested: requested === memberNote ? undefined : requested, firstNote',
    failure: 'Continue reading',
    kind: 'control',
    evidence:
      'L32 in docs/verification.md and scripts/prove-guards.ts drop an explicit request for the default member note.',
  },
  {
    suite: 'discovery',
    tag: 'L32',
    file: home,
    before: 'href={catalogLink(options)}>Reload',
    after: 'href="/">Reload',
    failure: 'retry query after failed discovery',
    kind: 'control',
    evidence:
      'L32 in docs/verification.md and scripts/prove-guards.ts replace the retry destination with the home page.',
  },
] satisfies Fault[]
