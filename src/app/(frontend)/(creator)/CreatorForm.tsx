'use client'

import { type ReactNode, useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import { creatorAction, type Command } from './actions'
import styles from './creator.module.css'

type FormProps = {
  command: Command
  label: string
  children?: ReactNode
  primary: string
  secondary?: string
  tone?: 'primary' | 'ink' | 'danger'
  confirmation?: string
}

function Actions({ command, primary, secondary, tone = 'primary', confirmation }: FormProps) {
  const { pending, data } = useFormStatus()
  const saving = pending && data?.get('intent') === 'save'
  const submit = {
    className: cn('btn', tone !== 'ink' && tone),
    name: command.type === 'withdraw' ? 'confirm' : 'intent',
    value: command.type === 'withdraw' ? 'yes' : command.type === 'note' ? 'publish' : 'submit',
    disabled: pending,
  }
  const label = pending && !saving ? 'Processing…' : primary
  return <div className={styles.actions}>
    {secondary && (
      <button className="btn secondary" type="submit" name="intent" value="save" disabled={pending}>
        {saving ? 'Saving…' : secondary}
      </button>
    )}
    {confirmation ? (
      <ConfirmSubmit {...submit} danger={tone === 'danger'} title={`Confirm action — ${primary}?`} description={confirmation} confirmLabel={primary}>
        {label}
      </ConfirmSubmit>
    ) : <button {...submit} type="submit">{label}</button>}
  </div>
}

export function CreatorForm(props: FormProps) {
  const [error, action, pending] = useActionState(creatorAction.bind(null, props.command), '')
  return (
    <form action={action} aria-label={props.label} aria-busy={pending} className={cn('stack', styles.form)}
      onReset={event => event.preventDefault()}>
      {props.children}
      {error && !pending && <p role="alert" className="error">{error}</p>}
      <Actions {...props} />
    </form>
  )
}
