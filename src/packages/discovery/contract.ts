export type Event =
  | { eventName: 'discovery_impression' | 'discovery_no_results'; resultCount: number }
  | { eventName: 'discovery_click'; knowledgeBaseId: string }
  | { eventName: 'discovery_search_submit' }
