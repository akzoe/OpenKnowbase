import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const sha256 = data => createHash('sha256').update(data).digest('hex')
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
