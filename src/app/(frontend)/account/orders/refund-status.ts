export const refundStatuses = {
  requested: 'Refund under review',
  processing: 'Refund processing',
  rejected: 'Refund declined',
  failed: 'Refund failed, manual review needed',
  succeeded: 'Refunded',
} as const

export const adminRefundStatuses = {
  requested: '退款待审核',
  processing: '退款处理中',
  rejected: '退款已拒绝',
  failed: '退款失败，需人工处理',
  succeeded: '退款成功',
} satisfies Record<keyof typeof refundStatuses, string>
