import 'server-only'
import { normalizeEmail } from '@/lib/identity'
import { sandboxRecoveryEnabled } from '@/lib/sandbox-recovery'
import { siteOrigin } from '@/lib/site-origin'

const actions = { register: '注册账户', recover: '重设密码', bind: '绑定邮箱' }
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
  if (!config || normalizeEmail(email) !== email) throw new Error('邮件服务不可用。')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.from, to: [email], subject: `OpenKnowbase ${actions[purpose]}验证码`,
      text: `你正在 OpenKnowbase ${actions[purpose]}。验证码为 ${code}，5 分钟内有效。请勿转发。若非本人操作，请忽略此邮件。`,
    }),
  })
  if (!response.ok) throw new Error('邮件服务不可用。')
  const result = await response.json() as { id?: unknown }
  if (typeof result.id !== 'string' || !result.id.trim()) throw new Error('无法确认邮件请求。')
}
