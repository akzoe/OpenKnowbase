'use client'

import { useFormStatus } from 'react-dom'
import { cn } from '@/lib/cn'

export function SubmitOrder({ label, primary = false }: {
  label: string
  primary?: boolean
}) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" className={cn('btn', primary && 'primary')} disabled={pending}>
      {pending ? 'Processing…' : label}
    </button>
  )
}
