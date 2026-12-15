import { describe, expect, it } from 'vitest'
import { readRasterUpload } from '../../src/modules/raster-upload'
import { pixel } from '../helpers/avatar'

function upload(field = 'file', type = 'image/png', duplicate = false) {
  const body = new FormData()
  body.append(field, new Blob([new Uint8Array(pixel)], { type }), 'pixel.png')
  if (duplicate) body.append(field, 'extra')
  return new Request('https://example.test/', { method: 'POST', body })
}

describe('raster uploads', () => {
  it('accepts the exact size limit and preserves the original bytes', async () => {
    expect(await readRasterUpload(upload(), pixel.length)).toEqual({
      contentType: 'image/png', bytes: new Uint8Array(pixel).buffer,
    })
  })

  it('supports a different field and size policy for another application', async () => {
    expect(await readRasterUpload(upload('cover'), 1024, 'cover')).toMatchObject({ contentType: 'image/png' })
    expect(await readRasterUpload(upload(), pixel.length - 1)).toBe('oversize')
  })

  it('rejects a wrong field, duplicate fields and mismatched formats', async () => {
    expect(await readRasterUpload(upload('other'), 1024)).toBeNull()
    expect(await readRasterUpload(upload('file', 'image/png', true), 1024)).toBeNull()
    expect(await readRasterUpload(upload('file', 'image/jpeg'), 1024)).toBeNull()
  })

  it('limits the body even without a content length', async () => {
    const request = new Request('https://example.test/', {
      method: 'POST', body: new Uint8Array(18 * 1024),
      headers: { 'content-type': 'multipart/form-data; boundary=test' },
    })
    expect(await readRasterUpload(request, 1024)).toBe('oversize')
  })
})
