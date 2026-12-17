import Link from 'next/link'
import { cn } from '@/lib/cn'
import { myBases, productDraft } from '@/lib/creator'
import { SaleState, terms } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: '创作工作台' }

export default async function Dashboard() {
  const bases = await myBases()
  const active = bases.filter(base => base.saleStatus === 'active' && !base.saleBlocked && !base.restricted)
  return <>
    <header className={styles.bar}>
      <div><span className="eyebrow">创作者</span><h1>创作工作台</h1></div>
      <div className={styles.actions}>
        <Link href="/creator-earnings" className="btn secondary">我的收益</Link>
        {bases.length > 0 && <Link href="/kb-create" className="btn primary">创建知识库</Link>}
      </div>
    </header>
    <dl className={styles.stats} aria-label="知识库统计">
      <div><dt>全部知识库</dt><dd>{bases.length}</dd></div>
      <div><dt>在售</dt><dd>{active.length}</dd></div>
      <div><dt>未在售</dt><dd>{bases.length - active.length}</dd></div>
    </dl>
    <section className="panel stack">
      <h2>我的知识库</h2>
      {bases.length ? <ul className={styles.list}>
        {bases.map(base => {
          const product = base.effectiveVersion ? base : productDraft(base)
          const href = `/creator-products/${base.id}`
          return <li key={base.id} className={styles.bar}>
            <div className={styles.item}>
              <div className="row"><h3><Link href={href}>{product.title}</Link></h3><SaleState base={base} /></div>
              <p className="muted">{product.category} · {terms(product)}</p>
            </div>
            <div className={cn(styles.actions, styles.manage)}>
              {!base.restricted && <Link className={styles.back} href={`/kb-note-edit/new?base=${base.id}`}>新建笔记</Link>}
              <Link href={href} className="btn secondary">管理知识库</Link>
            </div>
          </li>
        })}
      </ul> : <div className={styles.empty}>
        <p className="muted">还没有知识库。创建后就能写笔记、设置订阅价格。</p>
        <Link href="/kb-create" className="btn primary">创建知识库</Link>
      </div>}
    </section>
  </>
}
