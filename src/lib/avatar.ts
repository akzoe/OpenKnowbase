import 'server-only'
import { avatarBucket } from '@/lib/cms'
import { readRasterUpload, validRaster as checkRaster } from '@/modules/raster-upload'

const maxBytes = 5 * 1024 * 1024

// Never derive a key from a filename, URL or submitted user ID.
export const avatarKey = (id: number) => `avatars/${id}`
export const avatarUrl = (version: string) => `/api/v1/account/avatar?v=${encodeURIComponent(version)}`

export async function currentAvatar(id: number) {
  const object = await (await avatarBucket()).head(avatarKey(id))
  return object ? avatarUrl(object.version) : null
}

export async function removeAvatar(id: number) {
  await (await avatarBucket()).delete(avatarKey(id))
}

export function validRaster(buffer: ArrayBuffer, type: string) {
  return checkRaster(buffer, type, maxBytes)
}

export function readAvatar(request: Request) {
  return readRasterUpload(request, maxBytes)
}
