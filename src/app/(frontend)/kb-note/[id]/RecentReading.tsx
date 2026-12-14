'use client'

import { useEffect } from 'react'
import { recordOpening } from './actions'

export function RecentReading({ id }: { id: number }) {
  useEffect(() => {
    function opened() {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', opened)
      // A failed history write must never interrupt reading.
      void recordOpening(id).catch(() => console.warn('未能保存最近阅读'))
    }
    document.addEventListener('visibilitychange', opened)
    opened()
    return () => document.removeEventListener('visibilitychange', opened)
  }, [id])
  return null
}
