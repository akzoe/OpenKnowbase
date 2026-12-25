import { setImmediate } from 'node:timers/promises'
import { crc32 } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { readRasterUpload } from '@/packages/avatars/raster'
import { pixel } from '../helpers/avatar'

function upload(field = 'file', type = 'image/png', duplicate = false) {
  const body = new FormData()
  body.append(field, new Blob([new Uint8Array(pixel)], { type }), 'pixel.png')
  if (duplicate) body.append(field, 'extra')
  return new Request('https://example.test/', { method: 'POST', body })
}

function streamed(source: UnderlyingDefaultSource<Uint8Array>, headers: HeadersInit = {
  'content-type': 'multipart/form-data; boundary=test',
}) {
  // Pull only once the reader is waiting, so the producer can reuse its buffer.
  const body = new ReadableStream(source, { highWaterMark: 0 })
  const init = { method: 'POST', body, headers, duplex: 'half' }
  return new Request('https://example.test/', init)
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

  it('preserves slow one-byte fragments even when the producer reuses its buffer', async () => {
    const original = upload()
    const bytes = new Uint8Array(await original.arrayBuffer())
    const chunk = new Uint8Array(1)
    let offset = 0
    const request = streamed({
      async pull(controller) {
        if (offset === bytes.length) return controller.close()
        await setImmediate()
        chunk[0] = bytes[offset++]
        controller.enqueue(chunk)
      },
    }, original.headers)
    expect(await readRasterUpload(request, pixel.length)).toEqual({
      contentType: 'image/png', bytes: new Uint8Array(pixel).buffer,
    })
  })

  it('preserves a single read spanning multiple blocks and a partial tail', async () => {
    // Extend the PNG with a valid tEXt chunk before IEND.
    const text = Buffer.alloc(128 * 1024 + 12, 'a')
    text.writeUInt32BE(text.length - 12)
    text.write('tEXtComment\0', 4)
    text.writeUInt32BE(crc32(text.subarray(4, -4)), text.length - 4)
    const png = Buffer.concat([pixel.subarray(0, -12), text, pixel.subarray(-12)])
    const form = new FormData()
    form.set('file', new Blob([png], { type: 'image/png' }), 'large.png')
    const body = new Response(form)
    const request = new Request('https://example.test/', {
      method: 'POST', headers: body.headers, body: await body.arrayBuffer(),
    })
    expect(await readRasterUpload(request, png.length)).toEqual({
      contentType: 'image/png', bytes: new Uint8Array(png).buffer,
    })
  })

  it('rejects an empty stream, including empty chunks', async () => {
    const request = streamed({
      start(controller) {
        controller.enqueue(new Uint8Array())
        controller.close()
      },
    })
    expect(await readRasterUpload(request, 1024)).toBeNull()
  })

  it('cancels an undeclared body on the first byte over its limit', async () => {
    const cancel = vi.fn()
    let sentExtraByte = false
    const request = streamed({
      start(controller) { controller.enqueue(new Uint8Array(17 * 1024)) },
      pull(controller) {
        if (sentExtraByte) return controller.close()
        sentExtraByte = true
        controller.enqueue(new Uint8Array(1))
      },
      cancel,
    })
    expect(await readRasterUpload(request, 1024)).toBe('oversize')
    expect(sentExtraByte).toBe(true)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('rejects a declared oversize body without reading it', async () => {
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => controller.close())
    const request = streamed({ pull })
    request.headers.set('content-length', String(17 * 1024 + 1))
    expect(await readRasterUpload(request, 1024)).toBe('oversize')
    expect(pull).not.toHaveBeenCalled()
  })

  it('propagates a connection failure after a partial read', async () => {
    const dropped = new Error('connection dropped')
    const request = streamed({
      start(controller) { controller.enqueue(new Uint8Array(128)) },
      pull(controller) { controller.error(dropped) },
    })
    await expect(readRasterUpload(request, 1024)).rejects.toBe(dropped)
  })
})
