'use client'

import { usePathname } from 'next/navigation'

export function useAdminRoute() {
  const path = usePathname() ?? ''
  return path === '/admin' || path.startsWith('/admin/')
}
