export type Event =
  | { eventName: 'discovery_impression' | 'discovery_no_results'; resultCount: number }
  | { eventName: 'discovery_click'; knowledgeBaseId: string }
  | { eventName: 'discovery_search_submit' }

export const names = new Set<string>([
  'discovery_impression', 'discovery_click', 'discovery_search_submit', 'discovery_no_results',
] satisfies Event['eventName'][])
