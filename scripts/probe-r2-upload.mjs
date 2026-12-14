#!/usr/bin/env node
// Reusable probe for a Payload site that stores uploads in R2 through
// @payloadcms/storage-r2. Runs against a RUNNING app over HTTP only; it needs no
// project imports, so the same file works for any consumer of the plugin.
//
// Usage:
//   node scripts/probe-r2-upload.mjs --base http://127.0.0.1:3451 \
//     --collection media --filename seed-probe-pixel.png \
//     --email admin@example.com --password '...'   # or --token <jwt>
// Passing the password on the command line exposes it to other local processes;
// in shared environments prefer PROBE_PASSWORD / PROBE_TOKEN from a protected file.
//
// The probe proves, in order:
//   1. an upload creates the document AND its object (create is 201 + row is listed),
//   2. the object bytes come back unchanged through the collection file endpoint,
//   3. the same bytes survive a Worker restart (run twice; --expect-existing),
//   4. the guest read decision is recorded; with --require-private it must be denied.
// Exit code 0 means every requested check passed. Any failure prints one line and
// exits non-zero; nothing is written to disk.

import process from 'node:process'

const args = new Map()
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i]
  if (!key.startsWith('--')) fail(`unexpected argument ${key}`)
  const value = process.argv[i + 1]
  if (value === undefined || value.startsWith('--')) args.set(key, true)
  else { args.set(key, value); i++ }
}
const base = (typeof args.get('--base') === 'string' ? args.get('--base') : process.env.PROBE_BASE || 'http://127.0.0.1:3451').replace(/\/$/, '')
const collection = typeof args.get('--collection') === 'string' ? args.get('--collection') : 'media'
const filename = typeof args.get('--filename') === 'string' ? args.get('--filename') : 'seed-probe-pixel.png'
const email = typeof args.get('--email') === 'string' ? args.get('--email') : undefined
const password = (typeof args.get('--password') === 'string' ? args.get('--password') : undefined) ?? process.env.PROBE_PASSWORD
const token = (typeof args.get('--token') === 'string' ? args.get('--token') : undefined) ?? process.env.PROBE_TOKEN
const expectExisting = args.has('--expect-existing')

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

function fail(message) {
  console.error(`PROBE FAIL: ${message}`)
  process.exit(1)
}

async function login() {
  if (token) return token
  if (!email || !password) return null
  const response = await fetch(`${base}/api/users/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json().catch(() => null)
  if (response.status !== 200 || !body?.token) fail(`login returned ${response.status}`)
  return body.token
}

const jwt = await login()
const authHeaders = jwt ? { Authorization: `JWT ${jwt}` } : {}

const listResponse = await fetch(`${base}/api/${collection}?limit=100`, {
  headers: { ...authHeaders, connection: 'close' },
})
const list = await listResponse.json().catch(() => null)
const existing = list?.docs?.find((doc) => doc?.filename === filename)

if (!existing && expectExisting) fail(`${filename} is missing; the restart lost the object or the row`)

if (!existing) {
  if (!jwt) fail('an upload needs --email/--password or --token')
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), filename)
  form.append('_payload', JSON.stringify({ alt: 'probe pixel' }))
  const upload = await fetch(`${base}/api/${collection}`, {
    method: 'POST',
    headers: { ...authHeaders, connection: 'close' },
    body: form,
  })
  const doc = (await upload.json().catch(() => null))?.doc
  if (upload.status !== 201 || !doc?.url) fail(`upload returned ${upload.status}`)
  console.log(`PROBE upload 201 ${doc.url}`)
}

const mediaList = await (await fetch(`${base}/api/${collection}?limit=100`, {
  headers: { ...authHeaders, connection: 'close' },
})).json()
const doc = mediaList.docs.find((item) => item.filename === filename)
if (!doc) fail(`row ${filename} is not readable with the provided credentials`)

const fileResponse = await fetch(`${base}${doc.url}`, { headers: { ...authHeaders, connection: 'close' } })
if (fileResponse.status !== 200) fail(`file endpoint returned ${fileResponse.status}`)
const bytes = Buffer.from(await fileResponse.arrayBuffer())
if (!bytes.equals(png)) fail(`file bytes differ: expected ${png.length}, got ${bytes.length}`)
console.log(`PROBE get 200 byte-identical ${bytes.length} bytes`)

const guest = await fetch(`${base}${doc.url}`, { headers: { connection: 'close' } })
const requirePrivate = args.has('--require-private')
if (requirePrivate && guest.status === 200) fail('anonymous read is allowed; this collection must stay private')
console.log(`PROBE guest read ${guest.status}${requirePrivate ? '' : ' (observed)'}`)

console.log('PROBE PASS')
