import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './reading.module.css'

export default function MissingNote() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>Note not found</h1>
      <p>This note may have been withdrawn, unpublished or temporarily unavailable.</p>
      <div className={cn('row', styles.actions)}><Link className="btn primary" href="/">Back to home</Link></div>
    </main>
  )
}
