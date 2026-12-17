import { retiredFeature } from '@/packages/http/retired'
import { GET as orderStatus } from '../../knowledge-base-products/orders/status/route'

export function GET(request: Request) {
  return new URL(request.url).search ? orderStatus(request) : retiredFeature()
}
