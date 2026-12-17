export function priceInFen(input: string) {
  const amount = input.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null
  const [yuan, fen = ''] = amount.split('.')
  const result = Number(yuan + fen.padEnd(2, '0'))
  return Number.isSafeInteger(result) ? result : null
}
