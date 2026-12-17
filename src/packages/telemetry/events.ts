import 'server-only'

type Operation = 'register' | 'sign_in' | 'create' | 'start' | 'query' | 'confirm' | 'cancel' |
  'refund_request' | 'refund_review' | 'reconcile' | 'receipt' | 'configuration'

export function reportTransactionFailure(operation: Operation, reference?: string) {
  console.error('transaction.failed', {
    operation,
    reference: reference && /^[a-f0-9]{32}$/.test(reference) ? reference : null,
  })
}
