import { text } from 'node:stream/consumers'
import * as fc from 'fast-check'
import { prerenderToNodeStream } from 'react-dom/static'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { discover, optionsFor, type Query } from '@/packages/discovery/search'
import HomePage from '@/app/(frontend)/page'
import { GET } from '@/app/(frontend)/api/discovery/route'
import { POST } from '@/app/(frontend)/api/discovery/events/route'

const { database, listBases, viewer } = vi.hoisted(() => ({
  database: vi.fn(), listBases: vi.fn(), viewer: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/reading/catalog', () => ({ listBases, relationId: (id: number) => id }))
vi.mock('@/packages/storage/server', () => ({ database }))

const site = 'https://catalog.example'
const journeyId = crypto.randomUUID()
const payload = { journeyId, eventName: 'discovery_click', knowledgeBaseId: '1' }
let db: D1Database
let dispose: () => Promise<void>

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false })
  db = proxy.env.D1
  dispose = proxy.dispose
  await db.batch([
    `CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, display_name TEXT, role TEXT, disabled INTEGER)`,
    `CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, creator_id INTEGER, effective_version_id INTEGER,
      sale_status TEXT, restricted INTEGER, sale_blocked INTEGER)`,
    `CREATE TABLE categories (name TEXT COLLATE NOCASE UNIQUE, slug TEXT UNIQUE, description TEXT,
      icon TEXT, color TEXT, sort_order INTEGER, is_active INTEGER)`,
    `CREATE TABLE discovery_events (event_name TEXT, journey_id TEXT, knowledge_base_id INTEGER
      REFERENCES knowledge_bases(id), result_count INTEGER, created_at INTEGER)`,
    `CREATE TABLE orders (id INTEGER, status TEXT, buyer_id INTEGER, base_id INTEGER, paid_at TEXT)`,
    `CREATE TABLE grants (buyer_id INTEGER, base_id INTEGER, order_id INTEGER, starts_at TEXT, ends_at TEXT, revoked_at TEXT)`,
    `CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, status TEXT, price30 INTEGER, price365 INTEGER)`,
    `CREATE TABLE notes (id INTEGER PRIMARY KEY, base_id INTEGER, status TEXT, restricted INTEGER,
      position INTEGER, title TEXT, audience TEXT)`,
    `CREATE TABLE reading_history (base_id INTEGER)`,
    `INSERT INTO users VALUES (1, 'creator', '创作者', 'creator', 0)`,
    `INSERT INTO knowledge_bases VALUES (1, 1, 11, 'active', 0, 0), (2, 1, 12, 'active', 0, 0),
      (3, 1, 13, 'active', 0, 0), (4, 1, 14, 'active', 0, 0), (5, 1, 15, 'active', 1, 0)`,
    `INSERT INTO reading_history VALUES (2)`,
    `INSERT INTO product_versions VALUES (11, 1, 'approved', 990, 0), (12, 2, 'approved', 0, 9900),
      (13, 3, 'pending', 990, 0), (14, 4, 'approved', 0, 0)`,
    `INSERT INTO notes VALUES (1, 1, 'published', 0, 1, '仅会员', 'members'),
      (2, 1, 'published', 1, 1, '受限', 'public'), (3, 1, 'draft', 0, 1, '草稿', 'public'),
      (4, 2, 'withdrawn', 0, 0, '已撤回', 'public'), (5, 2, 'published', 0, 2, '第二篇', 'public'),
      (6, 2, 'published', 0, 1, '第一篇', 'public'), (7, 2, 'published', 0, 1, '同序', 'public'),
      (8, 3, 'published', 0, 1, '待审商品', 'public'), (9, 4, 'published', 0, 1, '无价格', 'public')`,
  ].map((sql) => db.prepare(sql)))
}, 30000)

beforeEach(async () => {
  database.mockReset().mockResolvedValue(db)
  viewer.mockReset().mockResolvedValue(null)
  vi.stubEnv('OKB_SITE_URL', site)
  await db.batch([db.prepare('DELETE FROM categories'), db.prepare('DELETE FROM discovery_events')])
  listBases.mockResolvedValue(['生活', 'Design', 'design', '城市人文'].map((category, index) => ({
    category, id: index + 1, title: `知识库 ${index + 1}`, description: '简介', creator: 1, effectiveVersion: index + 11,
    saleStatus: 'active', price30: 990, price365: 0, draft: { title: '不可见' },
  })))
})

afterEach(() => { vi.unstubAllEnvs() })
afterAll(async () => { await dispose?.() })

function post(input: unknown, origin: string | null = site, contentType = 'application/json') {
  const headers = new Headers({ 'Content-Type': contentType, 'X-Forwarded-For': '192.0.2.2' })
  if (origin) headers.set('Origin', origin)
  return POST(new Request(`${site}/api/discovery/events`, {
    method: 'POST', headers, body: typeof input === 'string' ? input : JSON.stringify(input),
  }))
}

const count = () => db.prepare('SELECT COUNT(*) AS n FROM discovery_events').first<number>('n')

describe('discovery events', () => {
  it.each(['discovery_impression', 'discovery_click', 'discovery_search_submit', 'discovery_no_results'])(
    'records only anonymous fields for %s', async (eventName) => {
      const response = await post({ ...payload, eventName, resultCount: 0, q: 'private', orderNumber: 'private',
        userId: 42, email: 'private@example.com', ip: '192.0.2.2', arbitrary: { raw: 'private' } })
      expect(response.status).toBe(204)
      expect(response.headers.get('cache-control')).toContain('no-store')
      expect(await db.prepare('SELECT * FROM discovery_events').first()).toEqual({
        event_name: eventName, journey_id: journeyId, knowledge_base_id: 1, result_count: 0,
        created_at: expect.any(Number),
      })
    },
  )

  it('rejects other origins, invalid bodies and non-discovery events', async () => {
    expect((await post(payload, null)).status).toBe(403)
    expect((await post(payload, 'https://other.example')).status).toBe(403)
    expect((await post(payload, site, 'text/plain')).status).toBe(400)
    for (const invalid of [null, [], '{bad', { ...payload, eventName: 'payment_completed' },
      { ...payload, journeyId: 'reader' }, { ...payload, q: 'x'.repeat(4096) }]) {
      expect((await post(invalid)).status).toBe(400)
    }
    expect(await count()).toBe(0)
  })

  it('omits unknown, protected or text IDs and out-of-range counts', async () => {
    for (const knowledgeBaseId of [5, '999', 'private']) {
      expect((await post({ ...payload, knowledgeBaseId, resultCount: 1001 })).status).toBe(204)
    }
    expect(await db.prepare('SELECT COUNT(*) AS n FROM discovery_events WHERE knowledge_base_id IS NULL AND result_count IS NULL').first('n')).toBe(3)
  })

  it('drops the 121st event silently, without consuming another journey’s budget', async () => {
    await db.prepare(`WITH RECURSIVE slots(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM slots WHERE i<120)
      INSERT INTO discovery_events (journey_id, event_name, created_at)
      SELECT ?, 'discovery_click', ? FROM slots`).bind(journeyId, Date.now()).run()
    expect((await post({ ...payload, journeyId: journeyId.toUpperCase() })).status).toBe(204)
    expect(await count()).toBe(120)
    expect((await post({ ...payload, journeyId: crypto.randomUUID() })).status).toBe(204)
    expect(await count()).toBe(121)
    await db.prepare('UPDATE discovery_events SET created_at = 0').run()
    expect((await post(payload)).status).toBe(204)
    expect(await count()).toBe(122)
  })
})

async function catalog(query = '') {
  const response = await GET(new Request(`${site}/api/discovery?${query}`))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return await response.json() as { categories: { name: string }[]; knowledgeBases: { id: string }[] }
}

async function home(params: Query = {}) {
  const { prelude } = await prerenderToNodeStream(await HomePage({ searchParams: Promise.resolve(params) }))
  return (await text(prelude)).replaceAll('<!-- -->', '')
}

describe('首页创作者入口', () => {
  it('[L25] every creation link follows the viewer role regardless of ownership and filters', async () => {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom(null, 'reader', 'creator', 'admin'),
      fc.integer({ min: 1, max: 10 }),
      fc.constantFrom('', '知识库', '简介', '不存在'),
      fc.boolean(),
      async (role, id, q, empty) => {
        viewer.mockResolvedValue(role ? { id, role } : null)
        if (empty) listBases.mockResolvedValueOnce([])
        const html = await home({ q })
        const hrefs = Array.from(html.matchAll(/href="(\/creator-(?:dashboard|onboarding))"/g), m => m[1])
        const count = (empty && q) || q === '不存在' ? 1 : 2
        expect(hrefs).toEqual(Array(count).fill(role === 'creator' ? '/creator-dashboard' : '/creator-onboarding'))
      },
    ), { numRuns: 16, examples: [['creator', 9, '', false]] })
  }, 30000)

  it('创作者在有结果、筛选无结果和空目录时均可进入工作台', async () => {
    viewer.mockResolvedValue({ id: 9, role: 'creator' })
    const action = /<a [^>]*href="\/creator-dashboard"[^>]*>Open dashboard<\/a>/g
    const results = await home()
    expect(results.match(action)).toHaveLength(2)
    expect(results).not.toContain('/creator-onboarding')
    const filtered = await home({ q: '不存在' })
    expect(filtered.match(action)).toHaveLength(1)
    expect(filtered).not.toContain('/creator-onboarding')
    listBases.mockResolvedValue([])
    const empty = await home()
    expect(empty.match(action)).toHaveLength(2)
    expect(empty).not.toContain('/creator-onboarding')
  })

  it.each([null, 'reader', 'admin'])('保留非创作者的申请链接 %s', async (role) => {
    if (role) viewer.mockResolvedValue({ id: 9, role })
    const html = await home()
    expect(html).toMatch(/href="\/creator-onboarding"[^>]*>Become a creator</)
    expect(html).toMatch(/href="\/creator-onboarding"[^>]*>Apply to become a creator</)
    expect(html).not.toContain('/creator-dashboard')
  })
})

describe('catalog pagination', () => {
  const bases = Array.from({ length: 301 }, (_, index) => ({
    id: 100 + index, creator: 1, effectiveVersion: 100 + index, saleStatus: 'active', price30: 990, price365: 0,
    category: index < 300 ? '设计' : '生活', title: `知识库 ${index}`, description: index < 300 ? '排版' : '美食',
  }))

  const ids = JSON.stringify(bases.map(({ id }) => id))

  beforeAll(async () => {
    await db.batch([
      db.prepare(`INSERT INTO knowledge_bases SELECT value, 1, value, 'active', 0, 0 FROM json_each(?)`).bind(ids),
      db.prepare(`INSERT INTO product_versions SELECT value, value, 'approved', 990, 0 FROM json_each(?)`).bind(ids),
    ])
  })

  afterAll(async () => {
    await db.batch([
      db.prepare('DELETE FROM product_versions WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
      db.prepare('DELETE FROM knowledge_bases WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    ])
  })

  it('[L17] count labels describe hidden matches even when the page cap prevents loading more', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 1, max: 55 }),
      fc.integer({ min: -5, max: 1 }),
      fc.constantFrom('popular', 'latest'),
      async (page, offset, sort) => {
        const capacity = Math.min(page, 50) * 6
        const size = capacity + offset
        listBases.mockResolvedValue(bases.slice(0, size))
        const html = await home({ page: String(page), sort })
        const shown = html.match(/<article\b/g)?.length ?? 0
        expect(shown).toBe(Math.min(capacity, size))
        expect(html.match(/aria-live="polite"[^>]*>([^<]+)/)?.[1])
          .toBe(`${shown < size ? 'Showing' : 'Total'} ${shown}`)
        expect(html.includes('Load more knowledge bases')).toBe(shown < size && shown < 300)
      },
    ), { numRuns: 12, examples: [[50, 1, 'latest'], [50, 0, 'popular'], [49, 1, 'latest']] })
  }, 30000)

  it.each([
    { size: 301, query: 'q=不存在', shown: 0, prefix: '', more: false },
    { size: 7, query: 'page=1', shown: 6, prefix: 'Showing', more: true },
    { size: 7, query: 'page=2', shown: 7, prefix: 'Total', more: false },
    { size: 301, query: 'page=49', shown: 294, prefix: 'Showing', more: true },
    { size: 300, query: 'page=50', shown: 300, prefix: 'Total', more: false },
    { size: 301, query: 'page=50', shown: 300, prefix: 'Showing', more: false },
    { size: 301, query: 'page=51&sort=latest', shown: 300, prefix: 'Showing', more: false },
    { size: 301, query: 'page=50&q=排版', shown: 300, prefix: 'Total', more: false },
    { size: 301, query: 'page=50&category=设计', shown: 300, prefix: 'Total', more: false },
  ])('counts displayed cards for $size bases with $query', async ({ size, query, shown, prefix, more }) => {
    listBases.mockClear().mockResolvedValue(bases.slice(0, size))
    const params = Object.fromEntries(new URLSearchParams(query))
    const html = await home(params)
    expect(listBases).toHaveBeenCalledTimes(1)
    expect(html.match(/<article\b/g) ?? []).toHaveLength(shown)
    const label = html.match(/aria-live="polite"[^>]*>([^<]+)/)?.[1]
    expect(label).toBe(prefix ? `${prefix} ${shown}` : undefined)
    if (!shown) expect(html).toContain('No matching knowledge bases')
    expect(html.includes('Load more knowledge bases')).toBe(more)
    expect(html).not.toContain('page=51')

    const options = optionsFor(params)
    if (params.page === '51') expect(options.page).toBe(50)
    const result = await discover(options)
    expect(result.knowledgeBases).toHaveLength(shown)
    expect(result.hasMore).toBe(more)
    expect(result.hasUndisplayedMatches).toBe(prefix === 'Showing')
  })

  it('keeps the capped count flag private at the discovery endpoint', async () => {
    listBases.mockResolvedValue(bases)
    const feed = await catalog('page=50')
    expect(Object.keys(feed).sort()).toEqual(['categories', 'hasMore', 'knowledgeBases'])
    expect(feed).toHaveProperty('hasMore', false)
    expect(feed.knowledgeBases).toHaveLength(300)
  })
})

describe('empty discovery results', () => {
  it('skips category and card lookups for an empty catalog', async () => {
    listBases.mockResolvedValueOnce([])
    expect(await discover(optionsFor({}))).toEqual({
      categories: [], knowledgeBases: [], selectedCategory: null, hasMore: false, hasUndisplayedMatches: false,
    })
    expect(database).not.toHaveBeenCalled()
    expect(viewer).not.toHaveBeenCalled()
  })

  it('still loads category metadata but skips cards when no bases match', async () => {
    await db.prepare(`INSERT INTO categories VALUES ('DESIGN','art',NULL,NULL,NULL,1,1)`).run()
    const result = await discover(optionsFor({ category: 'art', q: '不存在' }))
    expect(result.knowledgeBases).toEqual([])
    expect(result.selectedCategory).toMatchObject({ name: 'DESIGN', slug: 'art', kbCount: 2 })
    expect(result.categories).toContainEqual(result.selectedCategory)
    expect(database).toHaveBeenCalledTimes(1)
    expect(viewer).not.toHaveBeenCalled()
  })
})

describe('catalog categories', () => {
  it('[L26] an unknown category always offers clearing the filter, even with a search term', async () => {
    await fc.assert(fc.asyncProperty(
      fc.string({ maxLength: 16 }),
      fc.constantFrom('', '简介', 'no results'),
      async (suffix, q) => {
        const html = await home({ category: 'missing-' + suffix, q })
        expect(html).toContain('This category is unavailable')
        expect(html).not.toContain('shorter search')
        expect(html).toMatch(/href="\/"[^>]*>Clear search and filters</)
      },
    ), { numRuns: 12 })
  }, 30000)

  it('[L32] retry round-trips search text, category, order and page after a failed load', async () => {
    await fc.assert(fc.asyncProperty(
      fc.string({ maxLength: 20 }),
      fc.string({ maxLength: 20 }),
      fc.constantFrom('popular', 'latest'),
      fc.integer({ min: 1, max: 60 }),
      async (term, slug, sort, page) => {
        const params = { q: '书 & ' + term, category: '设计+/' + slug, sort, page: String(page) }
        listBases.mockRejectedValueOnce(new Error('offline'))
        const html = await home(params)
        const href = html.match(/href="([^"]+)">Reload knowledge bases<\/a>/)?.[1]
        expect(href).toBeDefined()
        const retry = new URL(href!.replaceAll('&amp;', '&'), site)
        expect(retry.origin + retry.pathname).toBe(site + '/')
        expect(optionsFor(Object.fromEntries(retry.searchParams)), 'retry query after failed discovery').toEqual(optionsFor(params))
      },
    ), { numRuns: 24 })
  }, 30000)

  it('分类不可用时提示清除筛选，不建议缩短关键词', async () => {
    await db.prepare(`INSERT INTO categories VALUES ('城市人文','urban',NULL,NULL,NULL,2,0)`).run()
    for (const params of [{ category: '城市人文' }, { category: 'urban' }, { category: 'unknown' },
      { category: 'urban', q: '简介' }]) {
      const html = await home(params)
      expect(html).toContain('This category is unavailable. Clear filters to see all knowledge bases.')
      expect(html).not.toContain('shorter search')
      expect(html).toMatch(/href="\/"[^>]*>Clear search and filters</)
    }
  })

  it('有效分类和纯关键词搜索保留各自的空结果说明', async () => {
    await db.prepare(`INSERT INTO categories VALUES ('DESIGN','art',NULL,NULL,NULL,1,1)`).run()
    expect(await home({ category: 'art', q: '不存在' })).toContain('Filtering by “DESIGN”. Clear filters to browse all knowledge bases.')
    expect(await home({ q: '不存在' })).toContain('Try a shorter search or browse all knowledge bases.')
  })

  it('区分空目录和加载失败，重试保留原筛选条件', async () => {
    listBases.mockResolvedValueOnce([])
    const empty = await home()
    expect(empty).toContain('No public knowledge bases yet')
    expect(empty).not.toContain('Clear search and filters')
    listBases.mockRejectedValueOnce(new Error('offline'))
    const failed = await home({ category: 'urban' })
    expect(failed).toContain('href="/?category=urban">Reload knowledge bases</a>')
    expect(failed).not.toContain('This category is unavailable')
  })

  it('preserves derived categories, ranking and safe card projections without metadata', async () => {
    const feed = await catalog()
    expect(feed.categories.map(({ name }) => name)).toEqual(['生活', 'Design', '城市人文'])
    expect(feed.knowledgeBases[0].id).toBe('2')
    expect(feed.knowledgeBases[1]).toMatchObject({ id: '1', versionId: 11, noteCount: 1 })
    expect(JSON.stringify(feed)).not.toContain('不可见')
  })

  it('selects the first public note by position and id only for approved priced products', async () => {
    const feed = await catalog()
    expect(feed.knowledgeBases).toMatchObject([
      { id: '2', publicNote: { id: 6, title: '第一篇' } },
      { id: '1', publicNote: null },
      { id: '3', publicNote: null },
      { id: '4', publicNote: null },
    ])
    expect(JSON.stringify(feed)).not.toMatch(/仅会员|受限|草稿|已撤回|待审商品|无价格/)
  })

  it('orders used active metadata and keeps old category links, without reviving disabled entries', async () => {
    await db.prepare(`INSERT INTO categories VALUES
      ('生活','daily','饮食',NULL,'#333333',5,1), ('DESIGN','art','排版','book','#abcdef',1,1),
      ('城市人文','urban',NULL,NULL,NULL,2,0), ('未使用','unused',NULL,NULL,NULL,0,1)`).run()
    const feed = await catalog('category=art')
    expect(feed.categories.map(({ name }) => name)).toEqual(['DESIGN', '生活'])
    expect(feed.categories[0]).toMatchObject({ slug: 'art', description: '排版', icon: 'book', color: '#abcdef', kbCount: 2 })
    expect(feed.knowledgeBases.map(({ id }) => id)).toEqual(['2', '3'])
    expect((await catalog('category=Design')).knowledgeBases).toEqual(feed.knowledgeBases)
    expect((await catalog('category=城市人文')).knowledgeBases).toEqual([])
    expect((await catalog('category=urban')).knowledgeBases).toEqual([])
    expect((await catalog()).knowledgeBases).toHaveLength(4)
  })
})
