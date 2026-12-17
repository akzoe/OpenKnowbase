import { buyerRefunds } from './history'
import 'server-only'

import { cms } from '@/packages/storage/server'
import type { Order } from '@/payload-types'

export const orderStatuses = {
  pending: 'Awaiting payment',
  paid: 'Paid',
  cancelled: 'Canceled',
  refunded: 'Refunded',
} as const

const pageSize = 20

export function parseOrderPage(value: string | string[] | undefined | null) {
  if (value == null) return 1
  const page = Number(value)
  if (typeof value !== 'string' || !Number.isInteger(page) || page < 1) return null
  return Number.isSafeInteger(page * pageSize) ? page : null
}

export async function readerOrders(buyer: number, page: number, status?: Order['status']) {
  const payload = await cms()
  const { docs, totalDocs } = await payload.find({
    collection: 'orders',
    where: { buyer: { equals: buyer }, ...(status ? { status: { equals: status } } : {}) },
    depth: 0,
    page,
    limit: pageSize,
    sort: ['-createdAt', '-id'],
  })

  const pending = docs.filter((order) => order.status === 'pending')
  const available = new Map<number, number>()
  if (pending.length) {
    const bases = await payload.find({
      collection: 'knowledge-bases',
      where: {
        id: { in: pending.map((order) => Number(order.base)) },
        saleStatus: { equals: 'active' },
        saleBlocked: { equals: false },
        restricted: { equals: false },
      },
      depth: 0,
      limit: pageSize,
      select: { effectiveVersion: true },
    })
    for (const base of bases.docs) {
      if (typeof base.effectiveVersion === 'number') available.set(base.id, base.effectiveVersion)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalDocs / pageSize))
  return {
    orders: docs.map((order) => ({
      id: order.id,
      reference: order.reference,
      title: order.title,
      amount: order.amount,
      termDays: order.termDays,
      provider: order.provider,
      status: order.status,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      updatedAt: order.updatedAt,
      baseId: Number(order.base),
      canContinuePay: order.status === 'pending' && order.provider !== 'stripe' && available.get(Number(order.base)) === order.version,
    })),
    pagination: {
      page,
      pageSize,
      total: totalDocs,
      totalPages,
      hasNext: page < totalPages,
      hasPrevious: page > 1,
      capped: false,
    },
  }
}

// The legacy orders API does not depend on the refund ledger.
export async function readerHistory(buyer: number, page: number, status?: Order['status']) {
  const { orders, pagination } = await readerOrders(buyer, page, status)
  const refunds = await buyerRefunds(orders.map(order => order.reference))
  return {
    orders: orders.map(order => ({ ...order, refund: refunds.get(order.reference) ?? null })),
    pagination,
  }
}
