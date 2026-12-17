import Link from 'next/link'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import type { ReactNode } from 'react'
import styles from './payment.module.css'

export type Query = Record<string, string | string[] | undefined>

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
    <main className={cn('wrap page', styles.frame)}>
      <section className={cn('panel stack', styles.sheet)} aria-labelledby="order-heading">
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

export function CancelOrderButton({ title }: { title: string }) {
  return (
    <ConfirmSubmit
      className="btn secondary"
      danger
      title="确认取消订单？"
      description={`将取消《${title}》的订单。取消后若要订阅，需要重新下单。`}
      confirmLabel="确认取消"
    >
      取消订单
    </ConfirmSubmit>
  )
}

export function Unavailable({ loginTo, retry }: { loginTo?: string; retry?: string }) {
  return (
    <OrderFrame step={0} title="暂时无法查看订单">
      <p>{retry ? '暂时无法核对订单和阅读权限。请勿重复付款，稍后重新查询。'
        : '请在下单时使用的浏览器中打开，或登录购买账户查看订单。'}</p>
      <div className="row">
        {retry && <a className="btn" href={retry}>重新查询</a>}
        {loginTo && <Link className="btn" href={`/login?returnTo=${encodeURIComponent(loginTo)}`}>登录</Link>}
        <Link className={cn('btn', (retry || loginTo) && 'secondary')} href="/orders/lookup">查询订单</Link>
        <Link className="btn secondary" href="/account/orders">我的订单</Link>
      </div>
    </OrderFrame>
  )
}
