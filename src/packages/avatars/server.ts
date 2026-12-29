import 'server-only'
import { avatarBucket } from '@/packages/storage/server'
import { avatarKey, avatarUrl } from './lib/objects'

export async function currentAvatar(id: number) {
  const object = await (await avatarBucket()).head(avatarKey(id))
  return object ? avatarUrl(object.version) : null
}

export async function removeAvatar(id: number) {
  await (await avatarBucket()).delete(avatarKey(id))
}
