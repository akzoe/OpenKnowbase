import 'server-only'
import { cms } from '@/packages/storage/server'
import { normalizePhone, phoneEmail } from '@/packages/identity/addresses'

// For server-side checkout only. A buyer ID is never evidence of phone ownership.
export async function resolveGuestBuyer(input: string): Promise<number> {
  const phone = normalizePhone(input)
  if (!phone) throw new Error('Enter an 11-digit mainland China phone number.')

  const payload = await cms()
  const findBuyer = async () => {
    const result = await payload.find({
      collection: 'users',
      depth: 0,
      limit: 1,
      where: { phone: { equals: phone } },
      select: { disabled: true, role: true },
    })
    return result.docs[0]
  }

  let buyer = await findBuyer()
  if (!buyer) {
    try {
      buyer = await payload.create({
        collection: 'users',
        data: {
          phone,
          email: phoneEmail(phone),
          password: crypto.randomUUID() + crypto.randomUUID(),
          role: 'reader',
          disabled: false,
          creatorRequested: false,
        },
      })
    } catch {
      // Another checkout may have inserted the unique phone while creating this order.
      buyer = await findBuyer()
    }
  }
  if (!buyer || buyer.disabled || buyer.role !== 'reader') {
    throw new Error('Couldn’t create the order. Try again later.')
  }
  return buyer.id
}
