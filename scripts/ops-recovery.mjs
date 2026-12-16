import { createHash } from 'node:crypto'
import { createReadStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const sha256 = data => createHash('sha256').update(data).digest('hex')
const entry = z.object({
  Path: z.string().min(1), Size: z.number().int().nonnegative(), MimeType: z.string().min(1),
  Metadata: z.record(z.string(), z.string()).optional(),
})

export function inventory(objects) {
  const rows = z.array(entry).parse(objects).map(({ Path, Size, MimeType, Metadata }) => {
    const metadata = Object.entries(Metadata ?? {}).filter(([key]) => !['mtime', 'btime', 'atime'].includes(key))
    return [Path, Size, MimeType, metadata.sort()]
  })
  if (new Set(rows.map(row => row[0])).size !== rows.length) throw Error('对象键重复。')
  return { objects: rows.length, inventorySha256: sha256(JSON.stringify(rows.sort(([a], [b]) => a < b ? -1 : 1))) }
}

export async function manifest(sql, source, copy) {
  const expected = inventory(source)
  if (expected.inventorySha256 !== inventory(copy).inventorySha256) throw Error('R2 清单不一致。')
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(sql)) {
    bytes += chunk.length
    hash.update(chunk)
  }
  if (!bytes) throw Error('D1 导出为空。')
  return { format: 1, d1Bytes: bytes, d1Sha256: hash.digest('hex'), ...expected }
}

async function list(bucket) {
  const objects = []
  let cursor
  do {
    const page = await bucket.list({ cursor, limit: 1 })
    for (const { key } of page.objects) {
      const object = await bucket.get(key)
      objects.push({
        Path: key, Size: object.size, MimeType: object.httpMetadata.contentType,
        Metadata: object.customMetadata, data: Buffer.from(await object.arrayBuffer()),
      })
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return objects
}

async function exercise({ D1, R2, COPY_DB, COPY_BUCKET }, directory) {
  await D1.batch([
    'CREATE TABLE orders(id INTEGER PRIMARY KEY, status TEXT)',
    'CREATE TABLE grants(order_id INTEGER UNIQUE REFERENCES orders(id), revoked_at TEXT)',
    'CREATE TRIGGER revoke AFTER UPDATE OF status ON orders WHEN NEW.status=\'refunded\' BEGIN UPDATE grants SET revoked_at=CURRENT_TIMESTAMP WHERE order_id=NEW.id; END',
    "INSERT INTO orders VALUES(1,'paid')", 'INSERT INTO grants VALUES(1,NULL)',
  ].map(sql => D1.prepare(sql)))
  await R2.put('avatars/1', new Uint8Array([0, 255, 1]), { httpMetadata: { contentType: 'image/png' } })
  await R2.put('media/示例.txt', '示例', { httpMetadata: { contentType: 'text/plain' }, customMetadata: { label: 'demo' } })

  const sql = join(directory, 'd1.sql')
  const [statements] = await D1.prepare('PRAGMA miniflare_d1_export(?,?,?);').bind(false, false).raw()
  writeFileSync(sql, statements.join('\n'))
  const objects = await list(R2)
  const hashes = new Map()
  for (const { Path, data } of objects) {
    hashes.set(Path, sha256(data))
    writeFileSync(join(directory, sha256(Path)), data)
  }
  const before = await manifest(sql, objects, objects)
  const { unstable_splitSqlQuery } = await import('wrangler')
  const backup = unstable_splitSqlQuery(readFileSync(sql, 'utf8'))
  await COPY_DB.batch(backup.map(statement => COPY_DB.prepare(statement)))
  for (const { Path, MimeType, Metadata } of objects) {
    await COPY_BUCKET.put(Path, readFileSync(join(directory, sha256(Path))), {
      httpMetadata: { contentType: MimeType }, customMetadata: Metadata,
    })
  }
  const restored = await list(COPY_BUCKET)
  const after = await manifest(sql, objects, restored)
  if (before.d1Sha256 !== after.d1Sha256 || restored.length !== 2 ||
      restored.some(object => hashes.get(object.Path) !== sha256(object.data))) throw Error('内容校验失败。')
  const active = db => db.prepare(`SELECT count(*) FROM orders o JOIN grants g ON o.id=g.order_id
    WHERE o.status='paid' AND g.revoked_at IS NULL`).first('count(*)')
  if (await active(COPY_DB) !== 1 || (await COPY_DB.prepare('PRAGMA foreign_key_check').raw()).length) {
    throw Error('订单、授权或外键恢复失败。')
  }
  await COPY_DB.prepare("UPDATE orders SET status='refunded' WHERE id=1").run()
  const revoked = await COPY_DB.prepare('SELECT revoked_at FROM grants WHERE order_id=1').first('revoked_at')
  if (!revoked || await active(D1) !== 1) throw Error('触发器或隔离检查失败。')
  return { ok: true, local: true, ...after, refundRevoked: true }
}

export async function drill() {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false'
  process.env.WRANGLER_SEND_METRICS = 'false'
  const { getPlatformProxy } = await import('wrangler')
  mkdirSync('tmp', { recursive: true })
  const directory = mkdtempSync(resolve('tmp', 'okb-drill-'))
  try {
    const configPath = join(directory, 'wrangler.jsonc')
    writeFileSync(configPath, JSON.stringify({
      name: 'okb-local-drill', compatibility_date: '2025-08-15',
      d1_databases: ['D1', 'COPY_DB'].map(binding => ({ binding, database_name: binding.toLowerCase(), database_id: crypto.randomUUID(), remote: false })),
      r2_buckets: ['R2', 'COPY_BUCKET'].map(binding => ({ binding, bucket_name: `local-${binding.toLowerCase().replace('_', '-')}`, remote: false })),
    }))
    const proxy = await getPlatformProxy({ configPath, envFiles: [], persist: false, remoteBindings: false })
    try {
      return await exercise(proxy.env, directory)
    } finally {
      await proxy.dispose()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, sql, source, copy] = process.argv.slice(2)
  const read = path => JSON.parse(readFileSync(path, 'utf8'))
  try {
    if (action === 'drill' && !sql) console.log(JSON.stringify(await drill()))
    else if (action === 'manifest' && copy) console.log(JSON.stringify(await manifest(sql, read(source), read(copy))))
    else throw Error('参数错误。')
  } catch {
    console.error('演练或备份核对失败。请检查 D1 导出、R2 清单和本地 Wrangler 环境。')
    process.exitCode = 1
  }
}
