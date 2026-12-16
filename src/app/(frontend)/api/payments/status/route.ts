import { retiredFeature } from '@/lib/retired-api'
import { GET as orderStatus } from '../../knowledge-base-products/orders/status/route'

export function GET(request: Request) {
  return new URL(request.url).search ? orderStatus(request) : retiredFeature()
}
