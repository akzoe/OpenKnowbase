'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export function HashRedirect({ sections }: { sections: string[] }) {
  const router = useRouter()
  useEffect(() => {
    const section = sections.find((id) => `#${id}` === window.location.hash)
    router.replace(`/legal/${section ?? 'terms'}`)
  }, [router, sections])
  return null
}
