'use client'

import { useFormStatus } from 'react-dom'

export function SubmitOrder({ label, secondary = false }: { label: string; secondary?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" className={secondary ? 'btn secondary' : 'btn'} disabled={pending}>
      {pending ? '处理中…' : label}
    </button>
  )
}
