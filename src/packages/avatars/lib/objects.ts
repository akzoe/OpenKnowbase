import 'server-only'
import { avatarBucket } from '@/packages/storage/server'
import { readRasterUpload } from '../raster'
import { validRaster } from './formats'

const maxBytes = 5 * 1024 * 1024

// Never derive a key from a filename, URL or submitted user ID.
export const avatarKey = (id: number) => `avatars/${id}`
export const avatarUrl = (version: string) => `/api/v1/account/avatar?v=${encodeURIComponent(version)}`

export async function loadAvatar(id: number) {
  const object = await (await avatarBucket()).get(avatarKey(id))
  if (!object) return null
  const bytes = await object.arrayBuffer()
  const type = object.httpMetadata?.contentType
  if (!type || !validRaster(bytes, type, maxBytes)) return 'invalid'
  return { bytes, type }
}

export async function replaceAvatar(id: number, request: Request) {
  const file = await readRasterUpload(request, maxBytes)
  if (!file || file === 'oversize') return file
  const object = await (await avatarBucket()).put(avatarKey(id), file.bytes, {
    httpMetadata: { contentType: file.contentType },
  })
  return avatarUrl(object.version)
}
