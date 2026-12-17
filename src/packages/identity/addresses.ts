import { z } from 'zod'

const emailFormat = z.email().max(254)

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 320) return null
  const email = input.trim().toLowerCase()
  if (email.endsWith('.invalid') || email.indexOf('@') > 64 || !emailFormat.safeParse(email).success) return null
  return email
}

export function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 32) return null
  const number = input.trim().replace(/[ -]/g, '').replace(/^\+?86/, '')
  return /^1[3-9]\d{9}$/.test(number) ? `+86${number}` : null
}

export function phoneEmail(phone: string): string {
  if (!/^\+861[3-9]\d{9}$/.test(phone)) throw new Error('A mainland China phone number is required')
  return `${phone.slice(1)}@phone.openknowbase.invalid`
}

export function isUsernameAvailableFormat(value: string): boolean {
  // Payload reserves these paths under /api/users/:username.
  return /^[A-Za-z0-9_]{2,30}$/.test(value) &&
    !/^(?:\d+|access|count|distinct|init|login|logout|me|unlock|verify|versions)$/i.test(value)
}

// Only return to business pages. Exclude auth loops, API endpoints and the CMS.
const destinations = [
  /^\/$/,
  /^\/account(?:\/(?:library|orders|profile))?$/,
  /^\/(?:checkout|kb-note-edit|creator-products)\/\d+$/,
  /^\/(?:kb-profile|kb-note)\/\d+(?:\.html)?$/,
  /^\/creator-profile\/[\w-]+(?:\.html)?$/,
  /^\/(?:creator-dashboard|creator-onboarding|creator-earnings|kb-create|support)$/,
  /^\/admin\/kbs\/(?:new|[1-9]\d{0,14})$/,
  /^\/admin\/(?:orders|kbs|content-review|users|support|finance|reconciliation)$/,
  /^\/payment\/(?:qr|success)$/,
  /^\/legal(?:\/(?:terms|privacy|creator|payment))?$/,
]

export function safeReturnTo(value: unknown, fallback = '/account/library'): string {
  if (typeof value !== 'string' || value.length > 2048 || /[\\\p{Cc}]/u.test(value)) return fallback
  const path = value.split(/[?#]/, 1)[0]
  if (!destinations.some((pattern) => pattern.test(path))) return fallback
  const url = new URL(value, 'https://local.invalid')
  return `${url.pathname}${url.search}${url.hash}`
}

export function hasPhoneAddress(account: { phone?: string | null; email: string }) {
  const phone = normalizePhone(account.phone)
  return !!phone && phone === account.phone && account.email === phoneEmail(phone)
}
