import { checkRole } from './role-check.mjs'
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
  '/admin/users', '/admin/orders', '/admin/content-review', '/admin/kbs', '/admin/kbs/[id]',
]
const manifest = JSON.parse(await readFile('.next/app-path-routes-manifest.json', 'utf8'))
const built = new Set(Object.entries(manifest)
  .filter(([key]) => key.endsWith('/page'))
  .map(([, route]) => route))
assert.deepEqual(pages.filter((route) => !built.has(route)), [], 'Missing business routes')
console.log(`Production manifest includes ${pages.length} business route patterns`)

const origin = new URL(process.env.PLAYWRIGHT_BASE_URL)
let checks = 0
async function request(path, status = 200, method = 'GET', options = {}) {
  const response = await fetch(new URL(path, origin), {
    ...options, method,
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
assert.equal(process.env.OKB_SANDBOX, '1')
assert.ok(process.env.OKB_SEED_PASSWORD)

async function api(path, expected = 200, cookie, data, method = data ? 'POST' : 'GET') {
  const headers = { origin: origin.origin, 'content-type': 'application/json' }
  if (cookie) headers.cookie = cookie
  const response = await request('/api/v2' + path, expected, method, { headers, body: JSON.stringify(data) })
  const envelope = await response.json()
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  assert.ok(envelope.meta.requestId && envelope.meta.requestId === response.headers.get('x-request-id'))
  assert.equal(Boolean(envelope.error), expected >= 400)
  return { status: response.status, data: envelope.data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}

const index = await api('')
assert.ok(index.data.routes.includes('POST /api/v2/orders/checkout'))
const detail = (await api(`/knowledge-bases/${book.id}`)).data
assert.equal(detail.title, book.title)
assert.ok(!Object.hasOwn(detail, 'draft'))
const member = detail.notes.find(note => note.audience === 'members')
const preview = (await api(`/notes/${member.id}`)).data
assert.equal(preview.deliveryKind, 'locked_preview')
assert.ok(!Object.hasOwn(preview, 'content'))
assert.equal((await api(`/notes/${book.publicNote.id}`)).data.deliveryKind, 'full')
await api('/account/library', 401)
await request('/api/v2/admin/governance', 403, 'POST')
// Use a separate local buyer so browser journeys retain their own orders and grants.
const { legalVersion } = (await api('/legal')).data
const registration = { email: `api-${crypto.randomUUID()}@example.org`, consent: true, legalVersion }
const challenge = (await api('/auth/email/register', 200, undefined, { ...registration, step: 'request' })).data
assert.ok(challenge.previewCode)
const buyer = (await api('/auth/email/register', 200, undefined, {
  ...registration, step: 'verify', challenge: challenge.challenge, code: challenge.previewCode, password: crypto.randomUUID(),
})).cookie
assert.ok(buyer?.startsWith('payload-token='))
const purchase = (await api('/orders/checkout', 201, buyer, {
  knowledgeBaseId: book.id, versionId: book.versionId, termDays: 30, acceptedTerms: true, provider: 'sandbox',
})).data
const order = '/orders/' + purchase.checkout.orderNumber
await api(order + '/sandbox-confirm', 200, buyer, {})
assert.equal((await api('/notes/' + member.id, 200, buyer)).data.deliveryKind, 'full')
await api(order + '/refund', 201, buyer, { reason: 'Preview refund' })

for (const [role, phone] of [['reader', '13800000003'], ['creator', '13800000002'], ['admin', '13800000001']]) {
  const { cookie } = await api('/auth/login', 200, undefined, { phone, password: process.env.OKB_SEED_PASSWORD, consent: true })
  assert.ok(cookie?.startsWith('payload-token='))
  const { user } = (await api('/account/me', 200, cookie)).data
  assert.equal(user.role, role)
  assert.ok(!Object.hasOwn(user, 'email') && !Object.hasOwn(user, 'sessions'))
  await checkRole(role, async (path, expected) => (await api(path, expected, cookie)).status)
  if (role === 'reader') {
    await api('/account/library', 200, cookie)
    await api('/orders', 200, cookie)
    await api(order, 404, cookie)
    await api('/support', 200, cookie)
    await api('/notes/' + member.id + '/open', 403, cookie, {})
  }
  if (role === 'creator') {
    assert.equal((await api('/notes/' + member.id, 200, cookie)).data.deliveryKind, 'full')
    await api('/creator/knowledge-bases/' + book.id, 200, cookie)
  }
  await api('/admin/kbs/' + book.id, role === 'admin' ? 200 : 403, cookie)
  if (role === 'admin') {
    const settings = { title: 'Section test', description: 'Private fixture', category: 'Writing',
      price30: 199, price365: 0, cover: null }
    const { creatorId } = (await api('/admin/kbs/' + book.id, 200, cookie)).data
    const created = (await api('/admin/kbs', 201, cookie, { ...settings, creatorId })).data
    const path = '/admin/kbs/' + created.id
    const { updatedAt } = (await api(path, 200, cookie)).data
    await api(path, 200, cookie, { ...settings, updatedAt, submit: true }, 'PUT')
    await api(path, 409, cookie, { ...settings, updatedAt, submit: false }, 'PUT')
    const { pending } = (await api(path, 200, cookie)).data
    assert.ok(pending)
    await api('/admin/reviews/' + pending, 200, cookie, { decision: 'approved' })
    const section = (await api(path + '/sections', 201, cookie, { title: 'First', position: 1 })).data
    const item = (await api(path + '/notes', 201, cookie, { title: 'Draft', body: 'Private', summary: 'Public',
      position: 1, sectionId: section.id, audience: 'members', publish: true })).data
    const publicBase = (await api('/knowledge-bases/' + created.id)).data
    assert.equal(publicBase.notes[0].section.title, 'First')
    assert.ok(!Object.hasOwn(publicBase.notes[0], 'body'))
    assert.equal((await api('/notes/' + item.id)).data.deliveryKind, 'locked_preview')
    const deletion = { confirm: true, reason: 'Preview complete' }
    const sectionPath = path + '/sections/' + section.id
    const removeSection = { ...deletion, updatedAt: (await api(sectionPath, 200, cookie)).data.updatedAt }
    await api(sectionPath, 409, cookie, removeSection, 'DELETE')
    const notePath = path + '/notes/' + item.id
    await api(notePath, 200, cookie, { ...deletion, updatedAt: (await api(notePath, 200, cookie)).data.updatedAt }, 'DELETE')
    await api(sectionPath, 200, cookie, removeSection, 'DELETE')
    await api(path, 200, cookie, { ...deletion, updatedAt: (await api(path, 200, cookie)).data.updatedAt }, 'DELETE')
    await api('/knowledge-bases/' + created.id, 404)
    await api('/admin/orders/queue', 200, cookie)
    await api('/admin/audit', 200, cookie)
    await api('/admin/reconciliation', 200, cookie)
    const { requestId } = (await api('/admin' + order, 200, cookie)).data
    await api('/admin' + order + '/refund', 200, cookie, { requestId, decision: 'approve', reason: 'Preview approved' })
    assert.equal((await api(order, 200, buyer)).data.status, 'refunded')
    assert.equal((await api('/notes/' + member.id, 200, buyer)).data.deliveryKind, 'locked_preview')
  }
  await api('/auth/logout', 200, cookie, {})
  await api('/account/me', 401, cookie)
}

await api('/auth/logout', 200, buyer, {})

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
