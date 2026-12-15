import type { ReactNode } from 'react'
import styles from './creator.module.css'

export const metadata = { robots: { index: false, follow: false } }

export default function CreatorLayout({ children }: { children: ReactNode }) {
  return <main className={`page wrap stack ${styles.desk}`}>{children}</main>
}
