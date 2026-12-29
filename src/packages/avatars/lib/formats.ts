export const formats = new Set(['image/png', 'image/jpeg', 'image/webp'])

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
