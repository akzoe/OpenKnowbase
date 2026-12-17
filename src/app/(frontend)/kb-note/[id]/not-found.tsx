import Link from 'next/link'
import { cn } from '@/lib/cn'
import styles from './reading.module.css'

export default function MissingNote() {
  return (
    <main className={cn('wrap page stack', styles.missing)}>
      <h1>找不到笔记</h1>
      <p>此笔记可能已被撤回、未发布，或暂时无法阅读。</p>
      <div className={cn('row', styles.actions)}><Link className="btn primary" href="/">返回首页</Link></div>
    </main>
  )
}
