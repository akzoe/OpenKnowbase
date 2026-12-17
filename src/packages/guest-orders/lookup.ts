import { provenOrders } from './proof'

// Allow only receipt fields even if storage gains additional columns.
export async function guestReceipts(phone: string) {
  return (await provenOrders(phone)).map(({ reference, title, termDays, amount, status, createdAt }) =>
    ({ reference, title, termDays, amount, status, createdAt }))
}
