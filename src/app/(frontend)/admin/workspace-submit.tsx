'use client'

import { useFormStatus } from 'react-dom'

export function WorkspaceSubmit({ command, children, className }: {
  command: string
  children: string
  className: string
}) {
  const { pending, data } = useFormStatus()
  return (
    <button type="submit" className={className} name="command" value={command} disabled={pending}>
      {pending && data?.get('command') === command ? '处理中…' : children}
    </button>
  )
}
