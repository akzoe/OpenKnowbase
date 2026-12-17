import { v1Response } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { avatarKey, avatarUrl, readAvatar, removeAvatar, validRaster } from '@/lib/avatar'
import { avatarBucket } from '@/lib/cms'
import { sameOrigin } from '@/lib/site-origin'

function failure(request: Request, status: number, message: string) {
  const code = status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN'
    : status === 404 ? 'NOT_FOUND' : status === 503 ? 'SERVICE_UNAVAILABLE' : 'VALIDATION_FAILED'
  return v1Response(request, null, status, { code, message })
}

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user) return failure(request, 401, 'Sign in first.')
    const object = await (await avatarBucket()).get(avatarKey(user.id))
    if (!object) return failure(request, 404, 'No profile photo set.')
    const bytes = await object.arrayBuffer()
    const type = object.httpMetadata?.contentType
    if (!type || !validRaster(bytes, type)) return failure(request, 404, 'Profile photo unavailable.')
    return new Response(bytes, {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  } catch {
    return failure(request, 503, 'Couldn’t load the photo. Try again later.')
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failure(request, 403, 'Invalid request origin.')
  try {
    const user = await viewer()
    if (!user) return failure(request, 401, 'Sign in first.')
    const file = await readAvatar(request)
    if (file === 'oversize') return failure(request, 413, 'Your profile photo must be 5 MB or smaller.')
    if (!file) return failure(request, 400, 'Select a valid JPG, PNG or WebP image.')
    const object = await (await avatarBucket()).put(avatarKey(user.id), file.bytes, {
      httpMetadata: { contentType: file.contentType },
    })
    return v1Response(request, { avatarUrl: avatarUrl(object.version) })
  } catch {
    return failure(request, 503, 'Couldn’t upload the photo. Try again later.')
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return failure(request, 403, 'Invalid request origin.')
  try {
    const user = await viewer()
    if (!user) return failure(request, 401, 'Sign in first.')
    await removeAvatar(user.id)
    return v1Response(request, { avatarUrl: null })
  } catch {
    return failure(request, 503, 'Couldn’t remove the photo. Try again later.')
  }
}
