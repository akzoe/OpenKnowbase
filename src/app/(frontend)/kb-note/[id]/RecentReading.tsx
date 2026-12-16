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
        console.warn('未能保存最近阅读')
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
      <span role="status">未能保存阅读记录，换设备后可能无法从本篇继续。</span>
      <button className="btn secondary" type="button" onClick={() => window.location.reload()}>刷新重试</button>
    </div>
  )
}
