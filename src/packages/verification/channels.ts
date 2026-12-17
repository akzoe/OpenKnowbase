import 'server-only'
import { normalizeEmail } from '@/packages/identity/addresses'
import { sandboxPhone, sandboxRecoveryEnabled } from '@/packages/verification/sandbox'
import { siteOrigin } from '@/packages/http/origin'

const actions = { register: 'Create account', recover: 'Reset password', bind: 'Link email' }
export type EmailPurpose = keyof typeof actions

function configuration() {
  if (process.env.OKB_LOCAL === '1' || process.env.OKB_SANDBOX === '1' ||
      process.env.OKB_ENV === 'local' || !siteOrigin()?.startsWith('https://')) return null
  const key = process.env.RESEND_API_KEY?.trim()
  const from = normalizeEmail(process.env.OKB_EMAIL_FROM)
  return key && from ? { key, from } : null
}

export function emailMode() {
  if (!process.env.PAYLOAD_SECRET?.trim()) return 'disabled'
  if (sandboxRecoveryEnabled()) return 'sandbox'
  return configuration() ? 'resend' : 'disabled'
}

export async function sendEmailCode(purpose: EmailPurpose, email: string, code: string) {
  const config = configuration()
  if (!config || normalizeEmail(email) !== email) throw new Error('Email service unavailable.')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.from, to: [email], subject: `OpenKnowbase verification code · ${actions[purpose]}`,
      text: `OpenKnowbase · ${actions[purpose]}. Your verification code is ${code}. It expires in 5 minutes. Do not share it. If you didn’t request this, ignore this email.`,
    }),
  })
  if (!response.ok) throw new Error('Email service unavailable.')
  const result = await response.json() as { id?: unknown }
  if (typeof result.id !== 'string' || !result.id.trim()) throw new Error('Couldn’t confirm the email request.')
}

export function recoveryOptions(intent: unknown) {
  const mode = emailMode()
  const sandbox = mode === 'sandbox'
  return { enabled: mode !== 'disabled', sandbox, demoPhone: sandbox && intent === 'setup' ? sandboxPhone.slice(3) : '' }
}
