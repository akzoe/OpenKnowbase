'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

// URL fragments never reach a Server Component. Only the old account tabs are destinations.
export function AccountRedirect({ signedIn }: { signedIn: boolean }) {
  const router = useRouter()
  useEffect(() => {
    function goToSection() {
      const section = window.location.hash.slice(1)
      if (['library', 'orders', 'profile'].includes(section)) router.replace(`/account/${section}`)
      else if (signedIn) router.replace('/account/library')
    }
    goToSection()
    window.addEventListener('hashchange', goToSection)
    return () => window.removeEventListener('hashchange', goToSection)
  }, [router, signedIn])
  return null
}
