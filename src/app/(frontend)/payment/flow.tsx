import Link from 'next/link'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import type { ReactNode } from 'react'
import styles from './payment.module.css'

export type Query = Record<string, string | string[] | undefined>

export const money = (fen: number) => `¥${(fen / 100).toFixed(2)}`

const dateOptions: Intl.DateTimeFormatOptions = {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Shanghai',
}
const customerDate = new Intl.DateTimeFormat('en-US', dateOptions)
const adminDate = new Intl.DateTimeFormat('zh-CN', dateOptions)

export function localDate(date: string, admin = false) {
  return (admin ? adminDate : customerDate).format(new Date(date))
}

const steps = ['Confirm order', 'Payment', 'Complete']

export function OrderFrame({ step, title, children }: {
  step: number
  title: string
  children: ReactNode
}) {
  return (
    <main className={cn('wrap page', styles.frame)}>
      <section className={cn('panel stack', styles.sheet)} aria-labelledby="order-heading">
        {step > 0 && (
          <ol className={styles.steps} aria-label="Subscription progress">
            {steps.map((label, index) => (
              <li key={label} aria-current={step === index + 1 ? 'step' : undefined}>
                <span aria-hidden="true">0{index + 1}</span> {label}
              </li>
            ))}
          </ol>
        )}
        <h1 id="order-heading">{title}</h1>
        {children}
      </section>
    </main>
  )
}

export function CancelOrderButton({ title }: { title: string }) {
  return (
    <ConfirmSubmit
      className="btn secondary"
      danger
      title="Cancel order?"
      description={`Cancel your order for “${title}”? You’ll need to place a new order to subscribe later.`}
      confirmLabel="Confirm cancellation"
    >
      Cancel order
    </ConfirmSubmit>
  )
}

export function Unavailable({ loginTo, retry }: { loginTo?: string; retry?: string }) {
  return (
    <OrderFrame step={0} title="Order unavailable">
      <p>{retry ? 'Couldn’t verify your order or access. Check again later before paying again.'
        : 'Open this page in the browser used for checkout or sign in to the purchasing account.'}</p>
      <div className="row">
        {retry && <a className="btn" href={retry}>Check again</a>}
        {loginTo && <Link className="btn" href={`/login?returnTo=${encodeURIComponent(loginTo)}`}>Sign in</Link>}
        <Link className={cn('btn', (retry || loginTo) && 'secondary')} href="/orders/lookup">Find orders</Link>
        <Link className="btn secondary" href="/account/orders">My orders</Link>
      </div>
    </OrderFrame>
  )
}
