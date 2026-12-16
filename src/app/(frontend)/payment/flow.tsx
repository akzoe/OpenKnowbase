import Link from 'next/link'
import type { ReactNode } from 'react'
import styles from './payment.module.css'

export type Query = Record<string, string | string[] | undefined>

export function notePath(input: unknown) {
  return typeof input === 'string' && /^\/kb-note\/[1-9]\d{0,14}$/.test(input) ? input : ''
}

export function paymentUrl(step: 'qr' | 'success', reference: string, returnTo: string) {
  const query = new URLSearchParams({ order: reference })
  if (notePath(returnTo)) query.set('returnTo', returnTo)
  return `/payment/${step}?${query}`
}

export const money = (fen: number) => `¥${(fen / 100).toFixed(2)}`

export function localDate(date: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Shanghai',
  }).format(new Date(date))
}

const steps = ['确认订单', '支付', '完成']

export function OrderFrame({ step, title, children }: {
  step: number
  title: string
  children: ReactNode
}) {
  return (
    <main className={`wrap page ${styles.frame}`}>
      <section className={`panel stack ${styles.sheet}`} aria-labelledby="order-heading">
        {step > 0 && (
          <ol className={styles.steps} aria-label="订阅进度">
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

export function Unavailable() {
  return (
    <OrderFrame step={0} title="暂时无法查看订单">
      <p>请在下单时使用的浏览器中打开，或登录购买账户查看订单。</p>
      <div className="row">
        <Link className="btn" href="/orders/lookup">查询订单</Link>
        <Link className="btn secondary" href="/account/orders">我的订单</Link>
      </div>
    </OrderFrame>
  )
}
