import type { Payload } from 'payload'
import { phoneEmail } from '@/packages/identity/addresses'
import { accounts, books, type Book } from './seed-content'

async function seedAccounts(payload: Payload, password: string) {
  const ids = new Map<string, number>()
  for (const account of accounts) {
    const email = phoneEmail(account.phone)
    const { docs } = await payload.find({
      collection: 'users',
      depth: 0,
      where: { email: { equals: email } },
      limit: 1,
    })
    const existing = docs[0]
    if (existing && (existing.phone !== account.phone || existing.role !== account.role)) {
      throw new Error(`本地账号 ${account.username} 已被占用或角色已更改，已停止初始化。`)
    }
    const user = existing ?? await payload.create({
      collection: 'users',
      overrideAccess: true,
      depth: 0,
      data: { ...account, email, password, disabled: false, creatorRequested: false },
    })
    ids.set(account.username, user.id)
  }
  return ids
}

async function seedBook(payload: Payload, creator: number, book: Book) {
  const { cover, notes, author: _author, ...terms } = book
  const { docs } = await payload.find({
    collection: 'knowledge-bases',
    depth: 0,
    where: { creator: { equals: creator }, cover: { equals: cover } },
    limit: 1,
  })
  // The last write sets effectiveVersion. Never reset a finished book or undo moderation.
  const existing = docs[0]
  if (existing?.effectiveVersion || existing?.restricted || existing?.saleBlocked) return
  if (existing && (existing.title !== terms.title || existing.draft)) {
    throw new Error(`本地已有使用 ${cover} 的草稿，已停止初始化。`)
  }
  const base = existing ?? await payload.create({
    collection: 'knowledge-bases',
    depth: 0,
    data: { ...terms, creator, cover, saleStatus: 'stopped', restricted: false, saleBlocked: false },
  })

  const versions = await payload.find({
    collection: 'product-versions',
    depth: 0,
    where: { base: { equals: base.id } },
    limit: 1,
  })
  const version = versions.docs[0] ?? await payload.create({
    collection: 'product-versions',
    depth: 0,
    data: { ...terms, base: base.id, status: 'approved' },
  })
  if (version.status !== 'approved' || version.title !== terms.title) {
    throw new Error(`《${terms.title}》存在其他审核版本，已停止初始化。`)
  }

  const saved = await payload.find({
    collection: 'notes',
    depth: 0,
    where: { base: { equals: base.id } },
    pagination: false,
    select: { position: true },
  })
  for (const [index, note] of notes.entries()) {
    const position = index + 1
    if (saved.docs.some((item) => item.position === position)) continue
    await payload.create({
      collection: 'notes',
      depth: 0,
      data: {
        ...note,
        position,
        base: base.id,
        status: 'published',
        publishedAt: new Date().toISOString(),
        restricted: false,
      },
    })
  }
  await payload.update({
    collection: 'knowledge-bases',
    id: base.id,
    depth: 0,
    data: { effectiveVersion: version.id, saleStatus: 'active' },
  })
}

// Test-only fixture for the storage-r2 pilot: exactly one media row created through
// the plugin, so Worker smoke tests can verify the upload chain end to end. Media
// writes stay denied for every user; only this local script can create the row.
// Idempotent by filename. Never holds real imagery.
const fixturePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
export const fixtureMediaFilename = 'seed-probe-pixel.png'

async function seedMediaProbe(payload: Payload) {
  const { avatarBucket } = await import('@/packages/storage/server')
  const bucket = await avatarBucket()
  const { docs } = await payload.find({
    collection: 'media',
    depth: 0,
    where: { filename: { equals: fixtureMediaFilename } },
    limit: 1,
    overrideAccess: true,
  })
  const existing = docs[0]
  if (existing) {
    const object = await bucket.head(existing.filename as string)
    if (object) return false
    // A crashed earlier run can leave the row without its R2 object; rebuild it.
    await payload.delete({ collection: 'media', id: existing.id, overrideAccess: true, depth: 0 })
  }
  await payload.create({
    collection: 'media',
    overrideAccess: true,
    depth: 0,
    data: { alt: '种子探针像素' },
    file: { name: fixtureMediaFilename, data: fixturePng, mimetype: 'image/png', size: fixturePng.length },
  })
  return true
}

async function seed() {
  // Payload config initializes the D1 binding on import. Check the mode before loading it.
  if (process.env.OKB_LOCAL !== '1') throw new Error('初始化仅限 OKB_LOCAL=1 的本地数据库。')
  if (!process.env.PAYLOAD_SECRET?.trim()) throw new Error('请先设置 PAYLOAD_SECRET。')
  const password = process.env.OKB_SEED_PASSWORD
  if (!password || password.trim().length < 12) {
    throw new Error('请设置至少 12 位的 OKB_SEED_PASSWORD。')
  }

  const { cms } = await import('@/packages/storage/server')
  const payload = await cms()
  try {
    const ids = await seedAccounts(payload, password)
    for (const book of books) {
      const creator = ids.get(book.author)
      if (!creator) throw new Error(`未找到作者 ${book.author}。`)
      await seedBook(payload, creator, book)
    }
    const mediaCreated = await seedMediaProbe(payload)
    console.info(
      `已核对 ${accounts.length} 个本地账号和 ${books.length} 个知识库。` +
        (mediaCreated ? '已写入媒体探针。' : '媒体探针已存在。'),
    ) 
  } finally {
    await payload.destroy()
  }
}

// The local Wrangler proxy keeps the Node event loop open after Payload shuts down.
seed().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : '本地初始化失败。')
    process.exit(1)
  },
)
