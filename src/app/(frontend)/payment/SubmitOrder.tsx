'use client'

import { useFormStatus } from 'react-dom'

export function SubmitOrder({ label, secondary = false, primary = false }: {
  label: string
  secondary?: boolean
  primary?: boolean
}) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" className={primary ? 'btn primary' : secondary ? 'btn secondary' : 'btn'} disabled={pending}>
      {pending ? '处理中…' : label}
    </button>
  )
}
