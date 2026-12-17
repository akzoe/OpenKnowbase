'use client'

import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { useFormStatus } from 'react-dom'
import { cn } from '@/lib/cn'
import { useHydrated } from './useHydrated'

type Props = Omit<ComponentPropsWithoutRef<'button'>, 'type' | 'onClick'> & {
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
}

export function ConfirmSubmit({ title, description, confirmLabel, cancelLabel = 'Cancel', danger, children, disabled, ...props }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { pending } = useFormStatus()
  const hydrated = useHydrated()
  const blocked = !hydrated || disabled || pending

  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      <AlertDialog.Trigger
        {...props}
        ref={trigger}
        type="submit"
        disabled={blocked}
        onClick={(event) => {
          event.preventDefault()
          const button = event.currentTarget
          if (button.formNoValidate || button.form?.reportValidity()) setOpen(true)
        }}
      >
        {children}
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="confirm-overlay">
          <AlertDialog.Content className="confirm-panel">
            <AlertDialog.Title>{title}</AlertDialog.Title>
            <AlertDialog.Description>{description}</AlertDialog.Description>
            <div className="row">
              <AlertDialog.Cancel className="btn secondary">{cancelLabel}</AlertDialog.Cancel>
              <AlertDialog.Action
                className={cn('btn', danger ? 'danger' : 'primary')}
                disabled={blocked}
                onClick={() => {
                  const button = trigger.current
                  if (button && !button.disabled) button.form?.requestSubmit(button)
                }}
              >
                {confirmLabel}
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Overlay>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
