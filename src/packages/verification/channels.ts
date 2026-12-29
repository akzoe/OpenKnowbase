import 'server-only'
import { deliveryConfigured } from './lib/delivery'
import { sandboxPhone, sandboxRecoveryEnabled } from './lib/local'

export function emailMode() {
  if (!process.env.PAYLOAD_SECRET?.trim()) return 'disabled'
  if (sandboxRecoveryEnabled()) return 'sandbox'
  return deliveryConfigured() ? 'resend' : 'disabled'
}

export function recoveryOptions(intent: unknown) {
  const mode = emailMode()
  const sandbox = mode === 'sandbox'
  return { enabled: mode !== 'disabled', sandbox, demoPhone: sandbox && intent === 'setup' ? sandboxPhone.slice(3) : '' }
}
