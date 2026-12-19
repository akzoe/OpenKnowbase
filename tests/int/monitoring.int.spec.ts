import * as fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'

import { businessReport, reconcile } from '../../scripts/ops-release.mjs'

const healthy = {
  grant_mismatch: 0,
  revenue_mismatch: 0,
  payment_issue: 0,
  overdue: 0,
  stalled_retry: 0,
  unreviewed: 0,
}

function report(counts: object) {
  return businessReport([{ success: true, results: [counts] }])
}

describe('只读业务告警', () => {
  it('只有完整且全部为零的回执才能解除告警', () => {
    expect(report(healthy)).toEqual({ ok: true, counts: healthy })
    expect(() => businessReport([])).toThrow()
    expect(() => businessReport([{ success: false, results: [healthy] }])).toThrow()
  })

  it.each(Object.keys(healthy))('单独出现 %s 也要告警，缺失或非法计数视为检查失败', (signal) => {
    const counts = { ...healthy, [signal]: 1 }
    expect(report(counts)).toEqual({ ok: false, counts })
    for (const value of [undefined, -1, 0.5, '0']) {
      expect(() => report({ ...healthy, [signal]: value })).toThrow()
    }
  })
})

const production = {
  OKB_ENV: 'production',
  OKB_SITE_URL: 'https://example.test',
  OKB_RECONCILE_SECRET: 'x'.repeat(32),
}

describe('生产定时补偿', () => {
  it.each([
    { OKB_LOCAL: '1' },
    { OKB_SANDBOX: '1' },
    { OKB_RECONCILE_SECRET: 'x'.repeat(31) },
    { OKB_SITE_URL: 'https://example.test/path' },
  ])('配置不符时不发出请求（%#）', async (change) => {
    const request = vi.fn()
    await expect(reconcile({ ...production, ...change }, request)).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })

  it('四单中有待处理项仍可成功，超过四单即使汇总吻合也要拒绝', async () => {
    const batch = { processed: 4, resolved: 3, deferred: 1, manual: 0 }
    const request = vi.fn(async () => Response.json(batch))
    expect(await reconcile(production, request)).toEqual({ ok: true, ...batch })
    expect(request).toHaveBeenCalledTimes(1)
    request.mockResolvedValueOnce(Response.json({ ...batch, processed: 5, deferred: 2 }))
    await expect(reconcile(production, request)).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(2)
  })
})

it('[H5] any positive monitor count prevents a clean report', async () => {
  const count = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 1_000_000 }))
  await fc.assert(
    fc.property(
      fc.record({
        grant_mismatch: count,
        revenue_mismatch: count,
        payment_issue: count,
        overdue: count,
        stalled_retry: count,
        unreviewed: count,
      }),
      (counts) => {
        expect(report(counts), 'positive monitor count must block clean status').toEqual({
          counts,
          ok: Object.values(counts).reduce((a, b) => a + b, 0) === 0,
        })
      },
    ),
    { examples: [[healthy], [{ ...healthy, overdue: 1 }]] },
  )
})

it('[H5] compensation requires a valid configuration and a balanced batch of at most four', async () => {
  const result = fc.constantFrom('resolved', 'manual', 'deferred')
  await fc.assert(
    fc.asyncProperty(
      fc.array(result, { maxLength: 8 }),
      fc.integer({ min: 1, max: 60 }),
      fc.boolean(),
      async (items, length, balanced) => {
        const batch = {
          processed: items.length,
          resolved: balanced ? 0 : 1,
          manual: 0,
          deferred: 0,
        }
        for (const item of items) batch[item]++
        const request = vi.fn(async () => Response.json(batch))
        const pending = reconcile(
          { ...production, OKB_RECONCILE_SECRET: 'x'.repeat(length) },
          request,
        )
        if (length >= 32 && items.length <= 4 && balanced) {
          expect(await pending).toEqual({ ...batch, ok: !items.includes('manual') })
        } else await expect(pending).rejects.toThrow()
        expect(request).toHaveBeenCalledTimes(Number(length >= 32))
      },
    ),
    {
      examples: [
        [[], 31, true],
        [Array(5).fill('resolved'), 32, true],
      ],
    },
  )
})
