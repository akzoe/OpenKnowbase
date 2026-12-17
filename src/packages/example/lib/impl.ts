export function uniqueIds(values: readonly number[]) {
  return Array.from(new Set(values.filter(value => Number.isSafeInteger(value) && value > 0)))
}
