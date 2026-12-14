import 'server-only'
import { cms } from '@/lib/cms'
import { normalizePhone, phoneEmail } from '@/lib/identity'

// For server-side checkout only. A buyer ID is never evidence of phone ownership.
export async function resolveGuestBuyer(input: string): Promise<number> {
  const phone = normalizePhone(input)
  if (!phone) throw new Error('请输入 11 位中国大陆手机号。')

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
    throw new Error('暂时无法创建订单，请稍后再试。')
  }
  return buyer.id
}
