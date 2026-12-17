import 'server-only'
import { avatarBucket } from '@/packages/storage/server'
import { readRasterUpload, validRaster as checkRaster } from '@/packages/avatars/raster'

const maxBytes = 5 * 1024 * 1024

// Never derive a key from a filename, URL or submitted user ID.
const avatarKey = (id: number) => `avatars/${id}`
const avatarUrl = (version: string) => `/api/v1/account/avatar?v=${encodeURIComponent(version)}`

export async function currentAvatar(id: number) {
  const object = await (await avatarBucket()).head(avatarKey(id))
  return object ? avatarUrl(object.version) : null
}

export async function removeAvatar(id: number) {
  await (await avatarBucket()).delete(avatarKey(id))
}

function validRaster(buffer: ArrayBuffer, type: string) {
  return checkRaster(buffer, type, maxBytes)
}

function readAvatar(request: Request) {
  return readRasterUpload(request, maxBytes)
}

export async function loadAvatar(id: number) {
  const object = await (await avatarBucket()).get(avatarKey(id))
  if (!object) return null
  const bytes = await object.arrayBuffer()
  const type = object.httpMetadata?.contentType
  if (!type || !validRaster(bytes, type)) return 'invalid'
  return { bytes, type }
}

export async function replaceAvatar(id: number, request: Request) {
  const file = await readAvatar(request)
  if (!file || file === 'oversize') return file
  const object = await (await avatarBucket()).put(avatarKey(id), file.bytes, {
    httpMetadata: { contentType: file.contentType },
  })
  return avatarUrl(object.version)
}
