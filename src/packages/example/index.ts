import { uniqueIds } from './lib/impl'

export function orderedIds(values: readonly number[]) {
  return uniqueIds(values).sort((a, b) => a - b)
}
