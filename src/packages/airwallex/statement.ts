import { airwallexGet, check } from './lib/client'
export { airwallexMode, cnyCents } from './lib/client'
export { airwallexScope } from './index'

export async function statementPage(resource: string, params: URLSearchParams) {
  check(resource === 'financial/settlements' || resource === 'settlement_records', 'invalid_input')
  return airwallexGet(`/api/v1/pa/${resource}?${params}`)
}
