import { afterEach, expect, it, vi } from 'vitest'
import { time } from '@/app/(frontend)/admin/workspace'
import { localDate } from '@/app/(frontend)/payment/flow'

vi.mock('@/packages/identity/session', () => ({ requireRole: vi.fn() }))
vi.mock('@/app/(frontend)/admin/actions', () => ({ governanceAction: vi.fn() }))
afterEach(() => { vi.restoreAllMocks() })

const dates = ['2024-02-29T15:59:59Z', '2024-02-29T16:00:00Z', '2026-01-01T00:05:03+08:00']

it('keeps Shanghai time and the distinct workspace and payment formats across midnight', () => {
  const options = { timeZone: 'Asia/Shanghai', timeStyle: 'short' } as const
  for (const value of dates) {
    const date = new Date(value)
    expect(time(value)).toBe(date.toLocaleString('zh-CN', { ...options, dateStyle: 'medium' }))
    expect(localDate(value)).toBe(date.toLocaleString('en-US', { ...options, dateStyle: 'long' }))
    expect(localDate(value, true)).toBe(date.toLocaleString('zh-CN', { ...options, dateStyle: 'long' }))
  }
})

it('displays invalid dates in the workspace but rejects them in both payment locales', () => {
  for (const value of ['', 'not a date']) {
    expect(time(value)).toBe('Invalid Date')
    expect(() => localDate(value)).toThrow(RangeError)
    expect(() => localDate(value, true)).toThrow(RangeError)
  }
})

it('does not create formatters per row', () => {
  const { DateTimeFormat } = Intl
  const formatter = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locale, options) {
    return new DateTimeFormat(locale, options)
  })
  const localeString = vi.spyOn(Date.prototype, 'toLocaleString')
  for (const value of dates) {
    time(value)
    localDate(value)
    localDate(value, true)
  }
  expect(formatter).not.toHaveBeenCalled()
  expect(localeString).not.toHaveBeenCalled()
})
