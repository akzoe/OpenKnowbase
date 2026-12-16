import Link from 'next/link'
import { redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { LookupForm } from '../../_identity/Forms'
import { AuthLayout } from '../../_identity/AuthLayout'
import styles from '../../_identity/identity.module.css'

export const metadata = { title: '手机号查订单', robots: { index: false } }

export default async function OrderLookupPage() {
  if (await viewer()) redirect('/account/orders')
  return (
    <AuthLayout>
      <header className={styles.heading}>
        <p className={styles.cardKicker}>游客订单</p>
        <h1 id="lookup-heading">手机号查订单</h1>
        <p className="muted">输入购买时的手机号，只查询本浏览器中仍有有效凭证的游客订单。</p>
      </header>
      <LookupForm />
      <p className="muted">更换设备或清除浏览器数据后，请登录查看全部订单。</p>
      <Link className="btn secondary" href="/login?returnTo=%2Faccount%2Forders">登录查看全部订单</Link>
      <nav className={styles.links} aria-label="订单帮助">
        <Link href="/recover?intent=setup&returnTo=%2Faccount%2Forders">首次购买，设置密码</Link>
        <Link href="/recover?returnTo=%2Faccount%2Forders">找回密码</Link>
      </nav>
    </AuthLayout>
  )
}
