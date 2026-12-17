import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './profile.module.css'

export default function BaseUnavailable() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>内容暂时不可用</h1>
      <p>这个知识库暂时无法阅读。你可以稍后再试，或查看其他知识库。</p>
      <div className={cn('row', styles.actions)}><Link href="/#explore" className="btn primary">发现知识库</Link></div>
    </main>
  )
}
