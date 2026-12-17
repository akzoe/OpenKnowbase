import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './profile.module.css'

export default function BaseUnavailable() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>Content unavailable</h1>
      <p>This knowledge base is unavailable. Try again later or browse other knowledge bases.</p>
      <div className={cn('row', styles.actions)}><Link href="/#explore" className="btn primary">Discover knowledge bases</Link></div>
    </main>
  )
}
