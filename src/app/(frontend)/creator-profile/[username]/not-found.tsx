import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './profile.module.css'

export default function AuthorUnavailable() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>找不到创作者</h1>
      <p>你可以浏览其他创作者的知识库。</p>
      <div className={cn('row', styles.actions)}><Link href="/#explore" className="btn primary">发现知识库</Link></div>
    </main>
  )
}
