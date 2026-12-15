'use client'

import { useEffect, useRef } from 'react'

type Event =
  | { eventName: 'discovery_impression' | 'discovery_no_results'; resultCount: number }
  | { eventName: 'discovery_click'; knowledgeBaseId: string }
  | { eventName: 'discovery_search_submit' }

function newJourney() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // A LAN preview can provide Web Crypto without the secure-context randomUUID method.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function send(event: Event) {
  try {
    const key = 'discovery-journey-id'
    let journeyId = sessionStorage.getItem(key)
    if (!journeyId || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(journeyId)) {
      journeyId = newJourney()
      sessionStorage.setItem(key, journeyId)
    }
    // Never attach account cookies or the page URL, which can contain search text.
    void fetch('/api/discovery/events', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...event, journeyId }),
    }).catch(() => {})
  } catch {
    // Session storage and secure-context APIs may be unavailable. Browsing still works.
  }
}

export function DiscoveryEvents({ resultCount }: { resultCount: number }) {
  const seen = useRef(false)
  useEffect(() => {
    if (!seen.current) {
      seen.current = true
      send({ eventName: 'discovery_impression', resultCount })
      if (!resultCount) send({ eventName: 'discovery_no_results', resultCount })
    }
    const form = document.getElementById('catalog-search')
    const feed = document.getElementById('explore')
    const search = () => send({ eventName: 'discovery_search_submit' })
    const click = ({ target }: MouseEvent) => {
      if (!(target instanceof Element)) return
      const id = target.closest<HTMLAnchorElement>('a[data-base-id]')?.dataset.baseId
      if (id) send({ eventName: 'discovery_click', knowledgeBaseId: id })
    }
    form?.addEventListener('submit', search)
    feed?.addEventListener('click', click)
    return () => {
      form?.removeEventListener('submit', search)
      feed?.removeEventListener('click', click)
    }
  }, [resultCount])
  return null
}
