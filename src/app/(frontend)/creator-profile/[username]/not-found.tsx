import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './profile.module.css'

export default function AuthorUnavailable() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>Creator not found</h1>
      <p>You can browse knowledge bases by other creators.</p>
      <div className={cn('row', styles.actions)}><Link href="/#explore" className="btn primary">Discover knowledge bases</Link></div>
    </main>
  )
}
