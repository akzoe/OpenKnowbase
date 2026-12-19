import type { Fault } from './types'

const suite = 'pilot-acceptance'
const statement = 'src/packages/earnings/statement.ts'
const queue = 'src/packages/payments/history.ts'

export default [
  {
    suite,
    tag: 'H4',
    file: 'src/packages/payments/lib/checkout.ts',
    before:
      '      JOIN order_shares s ON s.order_id=o.id AND s.creator_id=c.id AND s.terms_id IS NOT NULL\n',
    after: '',
    failure: 'promise resolved .*checkout[.]airwallex[.]com/example.* instead of rejecting',
    kind: 'historical',
    evidence:
      '78a2728:src/lib/transactions.ts reserved checkout without the order_shares join added by e8e1759.',
  },
  {
    suite,
    tag: 'L9',
    file: 'src/packages/payments/lib/refunds.ts',
    before: '  const result = await db.prepare(`UPDATE payment_ledger SET refund_id=?',
    after: `  if (status === 'succeeded') {
    await db.prepare("UPDATE orders SET status='refunded' WHERE reference=?").bind(reference).run()
    await db.prepare("UPDATE grants SET revoked_at=? WHERE order_id=(SELECT id FROM orders WHERE reference=?)").bind(now(), reference).run()
  }
  const result = await db.prepare(\`UPDATE payment_ledger SET refund_id=?`,
    failure: 'failed revocation must leave order paid',
    kind: 'control',
    evidence:
      'L9 was a test gap. Commit the order status separately before the grant revocation fails.',
  },
  {
    suite,
    tag: 'L10',
    file: 'src/packages/payments/process.ts',
    before: "const result = await syncPayment(order)\n      if (result !== 'resolved') return",
    after: 'await syncPayment(order)',
    failure: 'pending recheck must preserve the original issue',
    kind: 'historical',
    evidence:
      '9bf3b90:src/lib/transactions.ts reconcileOrder cleared issue after syncPayment regardless of outcome.',
  },
  {
    suite,
    tag: 'L21',
    file: queue,
    before: `OR (o.status='pending' AND (l.retry_at < (unixepoch()-600)*1000
        OR ((l.session_id IS NULL OR l.retry_at IS NULL) AND julianday(l.started_at)<julianday('now','-30 minutes'))))`,
    after:
      "OR (o.status='pending' AND l.started_at IS NOT NULL AND julianday(l.started_at)<julianday('now','-30 minutes'))",
    failure: 'payment queue must match retry state',
    kind: 'historical',
    evidence: '9ab70b0^:src/lib/transaction-history.ts adminQueue used only checkout age.',
  },
  {
    suite,
    tag: 'L21',
    file: queue,
    before: 'l.retry_at < (unixepoch()-600)*1000',
    after: '0',
    failure: 'payment queue must match retry state',
    kind: 'control',
    evidence:
      'Isolate the missed stalled retry in L21 without first failing on the healthy scheduled checkout.',
  },
  {
    suite,
    tag: 'L21',
    file: 'scripts/ops-release.mjs',
    before:
      "WHERE (o.status='pending' AND (l.session_id IS NULL OR l.retry_at IS NULL)\n      AND julianday",
    after: "WHERE (o.status='pending' AND julianday",
    failure: 'scheduled checkout must not trigger an overdue alert',
    kind: 'historical',
    evidence: '9ab70b0^:scripts/ops-release.mjs counted tracked scheduled payments as overdue.',
  },
  {
    suite: 'earnings',
    tag: 'L11',
    file: statement,
    before: 'creator, expected).run()\n  return result.meta.changes > 0',
    after: 'creator, expected).run()\n  return result.meta.changes === 1',
    failure: 'audited terms insert must report success',
    kind: 'historical',
    evidence: '78a2728:src/lib/earnings.ts setTerms required a single D1 change.',
  },
  {
    suite: 'earnings',
    tag: 'L11',
    file: statement,
    before: 'through, amount).run()\n  return result.meta.changes > 0',
    after: 'through, amount).run()\n  return result.meta.changes === 1',
    failure: 'exactly one audited settlement must succeed',
    kind: 'historical',
    evidence: '78a2728:src/lib/earnings.ts recordSettlement required a single D1 change.',
  },
  {
    suite: 'earnings',
    tag: 'L32',
    file: statement,
    before:
      'COALESCE((SELECT SUM(amount) FROM creator_settlements WHERE creator_id=?1 AND ?2=0),0) AS paid',
    after:
      'CASE WHEN EXISTS (SELECT 1 FROM lines WHERE gross<0) THEN 0 ELSE COALESCE((SELECT SUM(amount) FROM creator_settlements WHERE creator_id=?1 AND ?2=0),0) END AS paid',
    failure: 'refund must offset prior settlement',
    kind: 'control',
    evidence:
      'L32 coverage gap. Ignore prior payments after refund in both the validated and inserted amounts to avoid a CHECK constraint failure.',
  },
  {
    suite: 'reconciliation',
    tag: 'L32',
    file: 'src/packages/reconciliation/report.ts',
    before: 'const result = await db.batch(batch)',
    after:
      'batch.push(db.prepare("UPDATE payment_ledger SET updated_at=updated_at+1").bind())\n    const result = await db.batch(batch)',
    failure: 'statement import must preserve transaction rows',
    kind: 'control',
    evidence: 'L32 ledger write during a statement import from scripts/prove-guards.ts.',
  },
] satisfies Fault[]
