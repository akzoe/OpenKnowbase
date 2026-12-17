import { expect, it } from 'vitest'
import { orderedIds } from '../index'

it('orders valid IDs once without mutating the input', () => {
  const input = [10, -1, 2, 10, 2.5]
  expect(orderedIds(input)).toEqual([2, 10])
  expect(input).toEqual([10, -1, 2, 10, 2.5])
})
