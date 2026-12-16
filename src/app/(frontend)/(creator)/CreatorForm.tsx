'use client'

import { type ReactNode, useActionState } from 'react'
import { creatorAction, type Command } from './actions'
import styles from './creator.module.css'

export function CreatorForm({ command, label, children, primary, secondary, tone = 'primary' }: {
  command: Command
  label: string
  children?: ReactNode
  primary: string
  secondary?: string
  tone?: 'primary' | 'ink' | 'danger'
}) {
  const [error, action, pending] = useActionState(creatorAction.bind(null, command), '')
  const intent = command.type === 'note' ? 'publish' : 'submit'
  const primaryClass = tone === 'primary' ? 'btn primary' : tone === 'danger' ? `btn ${styles.danger}` : 'btn'
  return (
    <form action={action} aria-label={label} className={`stack ${styles.form}`}
      onReset={event => event.preventDefault()}>
      {children}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row">
        {secondary && (
          <button className="btn secondary" type="submit" name="intent" value="save" disabled={pending}>
            {secondary}
          </button>
        )}
        <button className={primaryClass} type="submit" name="intent" value={intent} disabled={pending}>
          {pending ? '处理中…' : primary}
        </button>
      </div>
    </form>
  )
}
