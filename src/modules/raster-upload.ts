const formats = new Set(['image/png', 'image/jpeg', 'image/webp'])

// Validate the claimed raster container. No filename or client-provided
// Content-Type is used when serving the object without this check.
export function validRaster(buffer: ArrayBuffer, type: string, maxBytes: number) {
  const bytes = new Uint8Array(buffer)
  if (!Number.isSafeInteger(maxBytes) || bytes.length < 24 || bytes.length > maxBytes || !formats.has(type)) return false
  const data = new DataView(buffer)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (type === 'image/png') {
    return bytes.length >= 57 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && tag(12) === 'IHDR' && data.getUint32(16) > 0 && data.getUint32(20) > 0 &&
      tag(bytes.length - 8) === 'IEND'
  }
  if (type === 'image/jpeg') {
    return data.getUint16(0) === 0xffd8 && bytes[2] === 0xff && data.getUint16(bytes.length - 2) === 0xffd9
  }
  return tag(0) === 'RIFF' && data.getUint32(4, true) === bytes.length - 8 && tag(8) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(tag(12)) && data.getUint32(16, true) <= bytes.length - 20
}

export async function readRasterUpload(request: Request, maxBytes: number, field = 'file') {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new RangeError('Invalid upload size limit')
  const maxBody = maxBytes + 16 * 1024
  const type = request.headers.get('content-type') || ''
  if (!request.body || !/^multipart\/form-data\s*;/i.test(type)) return null
  if (Number(request.headers.get('content-length')) > maxBody) return 'oversize'
  // Bound chunked requests as well, before allowing the multipart parser to buffer them.
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBody) {
      await reader.cancel()
      return 'oversize'
    }
    chunks.push(value)
  }
  const body = new Response(new Blob(chunks), { headers: { 'content-type': type } })
  const form = await body.formData().catch(() => null)
  if (!form || Array.from(form.keys()).length !== 1) return null
  const file = form.get(field)
  if (!file || typeof file === 'string' || !formats.has(file.type)) return null
  if (file.size > maxBytes) return 'oversize'
  const bytes = await file.arrayBuffer()
  return validRaster(bytes, file.type, maxBytes) ? { bytes, contentType: file.type } : null
}
