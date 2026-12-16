import Link from 'next/link'
import styles from './account.module.css'

export const sections = [
  { id: 'library', title: '我的知识库', description: '查看订阅期限，接着读上次的笔记。' },
  { id: 'orders', title: '我的订单', description: '继续支付，查看订单和退款状态。' },
  { id: 'profile', title: '个人资料', description: '修改用户名、显示名称和简介。' },
] as const

export function AccountNav({ current }: { current: (typeof sections)[number]['id'] }) {
  return (
    <nav aria-label="读者账户" className={styles.tabs}>
      {sections.map(({ id, title }) => (
        <Link key={id} href={`/account/${id}`} aria-current={current === id ? 'page' : undefined}>
          {title}
        </Link>
      ))}
    </nav>
  )
}
