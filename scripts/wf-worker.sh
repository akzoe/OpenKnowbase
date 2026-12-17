#!/usr/bin/env bash
# Run after wf-check.sh has migrated and seeded D1 inside the offline container.
set -euo pipefail
# NOTE: a bare [[ ... ]] does not exit under set -e in bash (compound command), so the
# environment assertion must use an explicit if. Empirically verified on bash 3.2/5.x.
if ! [[ $PWD == /work && ${OKB_LOCAL:-} == 1 && ${OKB_SITE_URL:-} == http://127.0.0.1:3451 ]]; then
  echo 'wf-worker.sh must run inside the /work container with OKB_LOCAL=1' >&2
  exit 1
fi
: "${PAYLOAD_SECRET:?Missing temporary Payload secret}"
: "${OKB_SEED_PASSWORD:?Missing temporary seed password for smoke logins}"
seed_password=$OKB_SEED_PASSWORD
unset OKB_SEED_PASSWORD OKB_SANDBOX OKB_REMOTE_MIGRATE
pnpm exec opennextjs-cloudflare build
test -s .open-next/worker.js

# Worker code must bind to workerd's own D1 and R2, not the Node CLI proxy.
# Keep the temporary secret out of the built assets, command line and logs.
vars=/work/.dev.vars
[[ ! -e $vars && ! -L $vars ]] || { echo 'Unexpected pre-existing Worker variables' >&2; exit 1; }
cleanup() {
  if [[ -n ${server:-} ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -f -- "$vars" /work/.smoke-seed-password
}
trap cleanup EXIT
(umask 077; set -C; printf 'PAYLOAD_SECRET=%s\nOKB_SITE_URL=%s\n' "$PAYLOAD_SECRET" "$OKB_SITE_URL" > "$vars")
# The smoke script needs the seed password for login assertions but it must not
# reach the Worker environment. Pass it through a 0600 file instead of argv/env.
rm -f -- /work/.smoke-seed-password
(umask 077; set -C; printf '%s' "$seed_password" > /work/.smoke-seed-password)
unset OKB_LOCAL PAYLOAD_SECRET OKB_SITE_URL seed_password
./node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 3451 \
  --no-show-interactive-dev-session --no-types --persist-to .wrangler/state &
server=$!

# Wait for the listener only. The first HTTP error must fail the check.
node --input-type=module <<'SMOKE'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

async function get(path) {
  const response = await fetch(new URL(path, 'http://127.0.0.1:3451'), {
    redirect: 'manual', signal: AbortSignal.timeout(30_000),
  })
  console.log(`Worker GET ${path} ${response.status}`)
  assert.equal(response.status, 200, `${path} returned HTTP ${response.status}`)
  return response
}

let ready
for (let attempt = 0; ; attempt++) {
  try {
    ready = await get('/api/health/ready')
    break
  } catch (error) {
    if (error.cause?.code !== 'ECONNREFUSED' || attempt >= 45) throw error
    await delay(1000)
  }
}
assert.equal((await ready.json()).status, 'ready')
const title = 'City Field Notes'
const catalog = await (await get('/api/discovery')).json()
assert.ok(catalog.knowledgeBases.length > 0 && catalog.categories.length > 0)
const filtered = await (await get(`/api/discovery?q=${encodeURIComponent(title)}`)).json()
assert.ok(filtered.knowledgeBases.some((book) => book.title === title))
const home = await get('/')
assert.match(home.headers.get('content-type') ?? '', /text\/html/)
assert.ok((await home.text()).includes(title), 'Homepage must include the seeded title')
console.log('Worker smoke checks passed with local D1')
SMOKE

# Extended smoke: login, the r2 media probe, access denials and reading access.
# Everything runs inside the same local Worker lifetime against the seeded state.
# Count the real R2 blob files in the local persisted binding, not just D1 rows.
r2_object_count() {
  find .wrangler/state/v3/r2 -type f -name '*.sqlite*' -prune -o -type f -print 2>/dev/null | wc -l | tr -d ' '
}
export SMOKE2_OBJECTS_BEFORE=$(r2_object_count)
node --input-type=module <<'SMOKE2'
import { checkRole } from './scripts/role-check.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = 'http://127.0.0.1:3451'
const r2ObjectsBefore = Number(process.env.SMOKE2_OBJECTS_BEFORE)
const origin = base
const password = readFileSync('/work/.smoke-seed-password', 'utf8')

async function post(path, body, cookie) {
  const headers = { 'content-type': 'application/json', origin, connection: 'close' }
  if (cookie) headers.cookie = cookie
  return fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual' })
}
async function getRaw(path, cookie) {
  // Force fresh sockets: with keep-alive, a wrangler-cli write to the same local
  // D1 between fetches intermittently resets the next reused connection (ECONNRESET
  // observed on workerd macOS and Linux). The assertions must test the app, not socket reuse.
  const headers = { connection: 'close' }
  if (cookie) headers.cookie = cookie
  return fetch(base + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(30_000) })
}

async function login(identity) {
  const res = await post('/api/auth/login', { ...identity, password, consent: true })
  assert.equal(res.status, 200, `login returned ${res.status}`)
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  assert.match(cookie, /^payload-token=/, 'login must set the payload token cookie')
  return cookie
}

function d1(sql) {
  const out = execFileSync(
    './node_modules/.bin/wrangler',
    ['d1', 'execute', 'D1', '--local', '--persist-to', '.wrangler/state', '--command', sql, '--json'],
    { encoding: 'utf8', timeout: 60_000 },
  )
  return JSON.parse(out)[0].results
}

// -- login smoke: admin and reader sessions both work inside workerd
const adminCookie = await login({ phone: '13800000001' })
const readerCookie = await login({ phone: '13800000003' })
console.log('login smoke passed (admin + reader)')
const account = await getRaw('/api/v2/account/me', readerCookie)
assert.equal(account.status, 200)
assert.equal((await account.json()).data.user.role, 'reader')
await checkRole('reader', async path => (await getRaw('/api/v2' + path, readerCookie)).status)
await checkRole('admin', async path => (await getRaw('/api/v2' + path, adminCookie)).status)
assert.equal((await post('/api/v2/orders/probe/sandbox-confirm', {}, readerCookie)).status, 404)

// Test the new D1 tables and audit targets without modifying the seeded books.
const kbPath = '/api/v2/admin/kbs'
const creatorId = d1("SELECT id FROM users WHERE role='creator' AND disabled=0 LIMIT 1")[0].id
const settings = { title: 'Worker fixture', creatorId, category: 'Test', description: 'Offline',
  cover: null, price30: 199, price365: 0 }
assert.equal((await post(kbPath, settings, readerCookie)).status, 403)
const created = await post(kbPath, settings, adminCookie)
assert.equal(created.status, 201)
const kbId = (await created.json()).data.id
assert.ok(Number.isSafeInteger(kbId))
const sectionPath = kbPath + '/' + kbId + '/sections'
const section = await post(sectionPath, { title: 'Part one', position: 1 }, adminCookie)
assert.equal(section.status, 201)
const sectionId = (await section.json()).data.id
assert.ok(Number.isSafeInteger(sectionId))
const noteResult = await post(kbPath + '/' + kbId + '/notes', { title: 'Article', summary: 'Intro', body: 'Private',
  position: 0, sectionId, audience: 'members', publish: false }, adminCookie)
assert.equal(noteResult.status, 201)
const draftId = (await noteResult.json()).data.id
assert.ok(Number.isSafeInteger(draftId))
assert.equal((await getRaw('/api/v2/notes/' + draftId, readerCookie)).status, 404)
assert.equal((await (await getRaw(sectionPath, adminCookie)).json()).data[0].count, 1)
assert.deepEqual(d1(`SELECT a.target FROM audit_events a JOIN users u ON u.id=a.actor_id
  WHERE u.role='admin' AND a.action IN ('admin.knowledge-base.create','admin.section.create','admin.note.create')
  ORDER BY a.id`).map(row => row.target), ['knowledge-base:' + kbId, 'section:' + sectionId, 'note:' + draftId])
console.log('Admin knowledge base, section, private draft and audit targets passed')

// -- media probe through the r2 plugin chain
const probeUrl = '/api/media/file/seed-probe-pixel.png'
const fixturePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const asAdmin = await getRaw(probeUrl, adminCookie)
assert.equal(asAdmin.status, 200, `admin media read returned ${asAdmin.status}`)
assert.ok(Buffer.from(await asAdmin.arrayBuffer()).equals(fixturePng), 'media bytes must match the seeded fixture')
console.log('media probe: admin read 200 byte-identical')

const asReader = await getRaw(probeUrl, readerCookie)
assert.equal(asReader.status, 403, `reader media read must be 403, got ${asReader.status}`)
const asGuest = await getRaw(probeUrl)
assert.equal(asGuest.status, 403, `guest media read must be 403, got ${asGuest.status}`)
console.log(`media probe: reader ${asReader.status}, guest ${asGuest.status} (denied)`)

// collection HTTP controls: reader list reads and any non-server-action create are refused
const readerList = await getRaw('/api/media', readerCookie)
assert.equal(readerList.status, 403, `reader media list must be 403, got ${readerList.status}`)
const guestList = await getRaw('/api/media')
assert.equal(guestList.status, 403, `guest media list must be 403, got ${guestList.status}`)
console.log('media probe: reader list 403, guest list 403 (denied)')

// media writes stay denied even for admins: row and object counts must not change
const before = d1('select count(*) as c from media')[0].c
const form = new FormData()
form.append('file', new Blob([fixturePng], { type: 'image/png' }), 'smoke-reject.png')
form.append('_payload', JSON.stringify({ alt: 'smoke reject' }))
const postForm = (cookie) =>
  fetch(base + '/api/media', {
    method: 'POST',
    headers: { ...(cookie ? { cookie } : {}), origin, connection: 'close' },
    body: form,
  })
const reject = await postForm(adminCookie)
assert.equal(reject.status, 403, `admin media create must be 403, got ${reject.status}`)
const rejectReader = await postForm(readerCookie)
assert.equal(rejectReader.status, 403, `reader media create must be 403, got ${rejectReader.status}`)
const rejectGuest = await postForm()
assert.equal(rejectGuest.status, 403, `guest media create must be 403, got ${rejectGuest.status}`)

// update/delete are likewise refused for every role: the contract denies all REST writes
const mediaId = d1('select id from media limit 1')[0].id
const mutate = (method, cookie) =>
  fetch(base + `/api/media/${mediaId}`, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), origin, connection: 'close' },
    body: method === 'PATCH' ? JSON.stringify({ alt: 'smoke mutation' }) : undefined,
  })
for (const [label, cookie] of [['admin', adminCookie], ['reader', readerCookie], ['guest', undefined]]) {
  const patched = await mutate('PATCH', cookie)
  assert.equal(patched.status, 403, `${label} media PATCH must be 403, got ${patched.status}`)
  const deleted = await mutate('DELETE', cookie)
  assert.equal(deleted.status, 403, `${label} media DELETE must be 403, got ${deleted.status}`)
}
console.log('media probe: PATCH/DELETE refused with 403 for admin, reader and guest')
const after = d1('select count(*) as c from media')[0].c
assert.equal(after, before, 'media row count must not change after a refused create')
const blobsAfter = execFileSync(
  'find',
  ['.wrangler/state/v3/r2', '-type', 'f', '!', '-name', '*.sqlite*', '-print'],
  { encoding: 'utf8' },
).trim().split('\n').filter(Boolean).length
assert.equal(blobsAfter, r2ObjectsBefore, 'R2 object count must not change after a refused create')
console.log(`media probe: admin/reader/guest create refused with 403, rows unchanged at ${after}, R2 objects unchanged at ${blobsAfter}`)

// -- reading access inside workerd
const notes = d1(
  `select n.id, n.audience from notes n join knowledge_bases b on b.id = n.base_id
   where b.title = 'City Field Notes' and b.sale_status = 'active' and b.sale_blocked = 0 and b.restricted = 0
     and n.status = 'published' and n.restricted = 0
   order by n.position, n.id`,
)
const publicNote = notes.find((n) => n.audience === 'public')
const memberNote = notes.find((n) => n.audience === 'members')
assert.ok(publicNote && memberNote, 'seed must provide both audiences')

const publicRead = await (await getRaw(`/api/knowledge-notes/${publicNote.id}`)).json()
assert.ok(publicRead.note?.content, 'public note must deliver content to guests')
console.log(`reading: guest public note ${publicNote.id} full`)

const locked = await (await getRaw(`/api/knowledge-notes/${memberNote.id}`, readerCookie)).json()
assert.equal(locked.note?.deliveryKind, 'locked_preview', 'unentitled reader must see a locked preview')
assert.ok(!locked.note?.content, 'locked preview must not carry content')
const notePath = `/api/v2/notes/${memberNote.id}`
assert.deepEqual((await (await getRaw(notePath, readerCookie)).json()).data, locked.note)
console.log(`reading: unentitled reader members note ${memberNote.id} locked without content`)

// Entitled reading proof: commerce writes are disabled inside workerd by design
// (sandboxEnabled in src/packages/payments/lib/policy.ts), so the grant state is injected directly
// into the disposable D1. This proves the grant-reading path, NOT purchase writes.
const readerId = d1(`select id from users where phone = '+8613800000003'`)[0].id
const memberBase = d1(`select base_id as baseId from notes where id = ${memberNote.id}`)[0].baseId
assert.equal(
  d1(`select count(*) as c from notes where base_id = ${memberBase} and audience = 'members'`)[0].c > 0,
  true,
)
const ref = `smoke-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
try {
  d1(`insert into orders (reference, buyer_id, base_id, version_id, title, term_days, amount, status, provider, paid_at, created_at, updated_at)
     select '${ref}', ${readerId}, b.id, b.effective_version_id, b.title, 30, b.price30, 'paid', 'sandbox',
       datetime('now'), datetime('now'), datetime('now') from knowledge_bases b where b.id = ${memberBase}`)
  const orderId = d1(`select id from orders where reference = '${ref}'`)[0].id
  d1(`insert into grants (buyer_id, base_id, order_id, starts_at, ends_at, created_at, updated_at)
     values (${readerId}, ${memberBase}, ${orderId}, datetime('now'), datetime('now', '+30 days'), datetime('now'), datetime('now'))`)
  const entitled = await (await getRaw(`/api/knowledge-notes/${memberNote.id}`, readerCookie)).json()
  assert.equal(entitled.note?.deliveryKind, 'full', 'granted reader must receive full delivery')
  assert.ok(entitled.note?.content, 'granted reader must receive content')
  assert.deepEqual((await (await getRaw(notePath, readerCookie)).json()).data, entitled.note)
  console.log(`reading: injected grant unlocks members note ${memberNote.id} in workerd`)
  d1(`update users set email = 'reader-smoke@example.com' where id = ${readerId} and role = 'reader'`)
  for (const identity of [{ email: 'reader-smoke@example.com' }, { phone: '13800000003' }]) {
    const session = await login(identity)
    const sameReader = await (await getRaw(`/api/knowledge-notes/${memberNote.id}`, session)).json()
    assert.equal(sameReader.note?.deliveryKind, 'full', 'both login methods must retain the original grant')
  }
  console.log('Worker email and legacy phone logins retained the same reading grant')
} finally {
  // orders/audit rows are immutable by schema triggers; revoking the grant removes
  // the active entitlement the same way a refund does, so reruns stay unentitled.
  d1(`update grants set revoked_at = datetime('now'), updated_at = datetime('now')
      where revoked_at is null and order_id in (select id from orders where reference = '${ref}')`)
}

const revoked = (await (await getRaw(notePath, readerCookie)).json()).data
assert.equal(revoked.deliveryKind, 'locked_preview')
assert.ok(!Object.hasOwn(revoked, 'content'))
console.log('Extended worker smoke passed: login, media probe, denials, Hono reading access and revocation')
SMOKE2

# Restart drill: bounce the local Worker against the same persisted state and confirm
# the probe object, an unrelated route and reading rules all survive the restart.
kill "$server" 2>/dev/null || true
wait "$server" 2>/dev/null || true
./node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 3451 \
  --no-show-interactive-dev-session --no-types --persist-to .wrangler/state &
server=$!
node --input-type=module <<'SMOKE3'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const base = 'http://127.0.0.1:3451'
const fixturePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

let up = false
for (let attempt = 0; attempt < 45; attempt++) {
  try {
    const res = await fetch(base + '/api/health/ready', { signal: AbortSignal.timeout(5000) })
    if (res.status === 200) { up = true; break }
  } catch (error) {
    if (error.cause?.code !== 'ECONNREFUSED') throw error
  }
  await delay(1000)
}
assert.ok(up, 'worker did not come back after restart')

const pw = (await import('node:fs')).readFileSync('/work/.smoke-seed-password', 'utf8')
const login = await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: base, connection: 'close' },
  body: JSON.stringify({ phone: '13800000001', password: pw, consent: true }),
})
assert.equal(login.status, 200, 'admin login after restart must work')
const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
const probe = await fetch(base + '/api/media/file/seed-probe-pixel.png', {
  headers: { connection: 'close', cookie },
})
assert.equal(probe.status, 200, `admin probe after restart returned ${probe.status}`)
assert.ok(Buffer.from(await probe.arrayBuffer()).equals(fixturePng), 'probe bytes must match after restart')
const guestProbe = await fetch(base + '/api/media/file/seed-probe-pixel.png', { headers: { connection: 'close' } })
assert.equal(guestProbe.status, 403, `guest probe after restart returned ${guestProbe.status}`)

const home = await fetch(base + '/', { headers: { connection: 'close' } })
assert.equal(home.status, 200)
assert.ok((await home.text()).includes('City Field Notes'), 'unrelated route must serve seeded content after restart')

const { execFileSync: run } = await import('node:child_process')
const noteRows = JSON.parse(run(
  './node_modules/.bin/wrangler',
  ['d1', 'execute', 'D1', '--local', '--persist-to', '.wrangler/state', '--json', '--command',
   "select n.id from notes n join knowledge_bases b on b.id = n.base_id where b.title = 'City Field Notes' and n.status = 'published' and n.audience = 'members' and n.restricted = 0 and b.restricted = 0 order by n.position, n.id limit 1"],
  { encoding: 'utf8', timeout: 60_000 },
))[0].results[0].id
const locked = await (await fetch(base + `/api/knowledge-notes/${noteRows}`, { headers: { connection: 'close' } })).json()
assert.equal(locked.note?.deliveryKind, 'locked_preview', 'guest reading rules must persist after restart')
assert.ok(!locked.note?.content)
console.log('Restart drill passed: probe denial, unrelated route and reading rules survive restart')
SMOKE3
