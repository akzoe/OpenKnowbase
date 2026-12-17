'use client'

import { useEffect, useState } from 'react'
import { recordOpening } from './actions'

export function RecentReading({ id }: { id: number }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    function opened() {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', opened)
      void recordOpening(id).then((saved) => {
        if (!saved) setFailed(true)
      }).catch(() => {
        console.warn('Couldn’t save your reading position')
        setFailed(true)
      })
    }
    document.addEventListener('visibilitychange', opened)
    opened()
    return () => document.removeEventListener('visibilitychange', opened)
  }, [id])
  if (!failed) return null
  return (
    <div className="notice row">
      <span role="status">Your reading position wasn’t saved. You may lose your place when switching devices.</span>
      <button className="btn secondary" type="button" onClick={() => window.location.reload()}>Refresh and retry</button>
    </div>
  )
}
