export function siteOrigin(): string | null {
  const configured = process.env.OKB_SITE_URL?.trim()
  if (!configured) {
    return process.env.OKB_LOCAL === '1' ? `http://localhost:${process.env.PORT || 3000}` : null
  }

  try {
    const url = new URL(configured)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === siteOrigin())
}
