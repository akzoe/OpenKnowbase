import Link from 'next/link'
import styles from './account.module.css'

export const sections = [
  { id: 'library', title: 'My library', description: 'Check your subscriptions and pick up where you left off.' },
  { id: 'orders', title: 'My orders', description: 'Continue payment or check order and refund status.' },
  { id: 'profile', title: 'Profile', description: 'Change your username, display name and bio.' },
] as const

export function AccountNav({ current }: { current: (typeof sections)[number]['id'] }) {
  return (
    <nav aria-label="Reader account" className={styles.tabs}>
      {sections.map(({ id, title }) => (
        <Link key={id} href={`/account/${id}`} aria-current={current === id ? 'page' : undefined}>
          {title}
        </Link>
      ))}
    </nav>
  )
}
