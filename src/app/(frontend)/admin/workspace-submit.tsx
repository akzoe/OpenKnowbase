'use client'

import { useActionState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'

type Confirmation = Pick<ComponentProps<typeof ConfirmSubmit>, 'title' | 'description' | 'confirmLabel' | 'danger'>

type Failure = 'invalid' | 'failed'
export type OperationAction = (data: FormData) => Promise<Failure>

export function OperationForm({ action, invalid, failed, children, className = 'stack', ...labels }: {
  action: OperationAction
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  invalid?: string
  failed?: string
  children: ReactNode
}) {
  const [result, submit, pending] = useActionState(
    (_: Failure | null, data: FormData) => action(data),
    null,
  )
  return (
    <form action={submit} className={className} {...labels} aria-busy={pending}
      onReset={event => event.preventDefault()}>
      {children}
      {result && !pending && <p role="alert" className="error">
        {result === 'invalid'
          ? invalid ?? '请核对操作对象，按要求填写原因，限 500 字。'
          : failed ?? '未能完成操作。请核对最新状态后再试。'}
      </p>}
    </form>
  )
}

export function WorkspaceNote(props: ComponentProps<'textarea'>) {
  return <textarea {...props} onInput={event => event.currentTarget.setCustomValidity('')} />
}

export function WorkspaceSubmit({ command, children, className, confirmation }: {
  command: string
  children: string
  className: string
  confirmation?: Confirmation
}) {
  const { pending, data } = useFormStatus()
  const label = pending && data?.get('command') === command ? '处理中…' : children
  const props = {
    className,
    name: 'command',
    value: command,
    disabled: pending,
    onClickCapture(event: MouseEvent<HTMLButtonElement>) {
      const field = event.currentTarget.form?.querySelector('textarea')
      if (!field) return
      const missing = (field.required || command === 'rejected') && !field.value.trim()
      field.setCustomValidity(missing ? '请填写内容，不能只填空格。' : '')
    },
  }
  return confirmation
    ? <ConfirmSubmit cancelLabel="取消" {...props} {...confirmation}>{label}</ConfirmSubmit>
    : <button type="submit" {...props}>{label}</button>
}
