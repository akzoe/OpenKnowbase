import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// Compare the production route manifest with the original live page census.
// A Payload catch-all returning 200 must not count as a migrated business page.
const pages = [
  '/', '/kb-profile/[id]', '/kb-note/[id]', '/creator-profile/[username]',
  '/checkout/[knowledgeBaseId]', '/payment/qr', '/payment/success', '/orders/lookup',
  '/legal', '/legal/[section]',
  '/login', '/recover', '/account', '/account/profile', '/account/orders', '/account/library',
  '/creator-onboarding', '/creator-dashboard', '/creator-products/[knowledgeBaseId]',
  '/kb-create', '/kb-note-edit/[id]',
  '/admin/users', '/admin/orders', '/admin/content-review', '/admin/kbs',
]
const manifest = JSON.parse(await readFile('.next/app-path-routes-manifest.json', 'utf8'))
const built = new Set(Object.entries(manifest)
  .filter(([key]) => key.endsWith('/page'))
  .map(([, route]) => route))
assert.deepEqual(pages.filter((route) => !built.has(route)), [], 'Missing business routes')
console.log(`Production manifest includes ${pages.length} business route patterns`)

const origin = new URL(process.env.PLAYWRIGHT_BASE_URL)
let checks = 0
async function request(path, status = 200, method = 'GET') {
  const response = await fetch(new URL(path, origin), {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  })
  assert.equal(response.status, status, `${method} ${path} returned ${response.status}, expected ${status}`)
  checks++
  return response
}

const documents = {
  terms: 'Terms of Service', privacy: 'Privacy Policy', cookies: 'Cookie Policy', copyright: 'Copyright',
  creator: 'Creator Agreement', payment: 'Payment and Refund Policy', contact: 'Contact', about: 'About',
}
for (const [section, title] of Object.entries(documents)) {
  const page = await request(`/legal/${section}`)
  const html = await page.text()
  assert.match(html, /<html[^>]* lang="en"/)
  assert.ok(html.includes(`<h1>${title}</h1>`), `Missing ${section} document`)
}
console.log(`Covered ${pages.length - 1 + Object.keys(documents).length} page entries`)

for (const [probe, status] of [['live', 'alive'], ['ready', 'ready']]) {
  const response = await request(`/api/health/${probe}`)
  assert.equal((await response.json()).status, status)
}
for (const path of ['/api/orders', '/api/v1/account/me']) {
  const response = await request(path, 401)
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  assert.ok((await response.json()).error)
}

const response = await request('/api/discovery?q=City Field Notes')
const { knowledgeBases } = await response.json()
const book = knowledgeBases.find(({ title }) => title === 'City Field Notes')
assert.ok(book, 'Preview catalog must include the seeded book')
assert.equal(book.noteCount, 3)
assert.equal(book.purchaseHint.priceMinorUnits, 1990)
assert.ok(Number.isSafeInteger(book.versionId) && book.versionId > 0)
assert.ok(!Object.hasOwn(book, 'draft'))
assert.match(response.headers.get('cache-control') ?? '', /no-store/)
const creator = await (await request(`/api/users/${book.user.username}`)).json()
assert.equal(creator.user.username, book.user.username)
assert.equal(creator.user.isCreator, true)
assert.ok(creator.knowledgeBases.some((base) => base.id === book.id))
assert.ok(!Object.hasOwn(creator.user, 'phone') && !Object.hasOwn(creator.user, 'email'))
const author = await request(`/creator-profile/${book.user.username}.html`)
assert.ok((await author.text()).includes(book.user.displayName))
const profile = await request(`/kb-profile/${book.id}.html`)
assert.ok((await profile.text()).includes(book.title), 'Legacy .html alias must resolve to the book')
const sitemap = await request('/sitemap.xml')
const xml = await sitemap.text()
assert.ok(xml.includes(`/kb-profile/${book.id}`))
for (const id of Object.keys(documents)) assert.ok(xml.includes(`/legal/${id}</loc>`))
assert.doesNotMatch(xml, /\/(?:account|checkout|admin|payment)\//)

for (const [source, target] of [
  ...['terms', 'privacy', 'cookies', 'copyright', 'contact', 'about'].map((id) => [`/${id}`, `/legal/${id}`]),
  ['/claim', '/login'], ['/register', '/login'], ['/admin/dashboard', '/admin/content-review'],
  ['/payment/wechat-native', '/payment/qr'], ['/payment/wechat-jsapi', '/payment/qr'],
]) {
  const redirect = await request(`${source}?from=preview`, 308)
  const location = new URL(redirect.headers.get('location'), origin)
  assert.equal(location.pathname, target)
  assert.equal(location.searchParams.get('from'), 'preview')
}
// Exercise every former HTTP method on the 21 permanently retired endpoints.
// Run against the isolated, seeded CI server only.
const retiredMethods = {
  'GET POST': ['posts', 'v1/posts', 'comments', 'messages'],
  'GET PATCH DELETE': ['posts/1', 'v1/posts/1'],
  'PATCH DELETE': ['comments/1', 'messages/1'],
  POST: ['likes', 'follows'],
  'GET PATCH POST': ['notifications'],
  DELETE: ['notifications/1', 'admin/posts/1'],
  PATCH: ['admin/posts/1/pin'],
  'GET PATCH': ['admin/withdrawals'],
  GET: ['admin/posts', 'admin/earnings', 'categories', 'search', 'payments/status', 'knowledge-base-products/orders/payment-intent'],
}
assert.equal(origin.origin, 'http://127.0.0.1:3451')
assert.equal(process.env.OKB_LOCAL, '1')
for (const [methods, paths] of Object.entries(retiredMethods)) {
  for (const path of paths) {
    for (const method of methods.split(' ')) {
      const retired = await request(`/api/${path}`, 410, method)
      assert.ok((await retired.json()).error)
    }
  }
}
for (const path of ['/learn/retired', '/feed', '/account/inbox', '/admin/analytics', '/creator-post/1']) {
  const retired = await request(path, 410)
  const lang = path.startsWith('/admin/') ? 'zh-CN' : 'en'
  assert.ok((await retired.text()).includes(`<html lang="${lang}">`), path)
}
console.log(`${checks} preview HTTP requests passed`)
