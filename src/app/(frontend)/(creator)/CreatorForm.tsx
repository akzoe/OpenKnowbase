'use client'

import { type ReactNode, useActionState } from 'react'
import { creatorAction, type Command } from './actions'
import styles from './creator.module.css'

export function CreatorForm({ command, label, children, primary, secondary }: {
  command: Command
  label: string
  children?: ReactNode
  primary: string
  secondary?: string
}) {
  const [error, action, pending] = useActionState(creatorAction.bind(null, command), '')
  const intent = command.type === 'note' ? 'publish' : 'submit'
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
        <button className="btn" type="submit" name="intent" value={intent} disabled={pending}>
          {pending ? '处理中…' : primary}
        </button>
      </div>
    </form>
  )
}
