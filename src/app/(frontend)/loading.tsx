'use client'

import { useAdminRoute } from './useAdminRoute'
import { PageSkeleton } from './PageSkeleton'

export default function Loading() {
  return <PageSkeleton label={useAdminRoute() ? '正在加载…' : 'Loading…'} />
}
