import Link from 'next/link'
import { cn } from '@/lib/cn'
import { myBases, productDraft } from '@/packages/publishing/author'
import { SaleState, terms } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: 'Creator dashboard' }

export default async function Dashboard() {
  const bases = await myBases()
  const active = bases.filter(base => base.saleStatus === 'active' && !base.saleBlocked && !base.restricted)
  return <>
    <header className={styles.bar}>
      <div><span className="eyebrow">Creator</span><h1>Creator dashboard</h1></div>
      <div className={styles.actions}>
        <Link href="/creator-earnings" className="btn secondary">My earnings</Link>
        {bases.length > 0 && <Link href="/kb-create" className="btn primary">Create a knowledge base</Link>}
      </div>
    </header>
    <dl className={styles.stats} aria-label="Knowledge base statistics">
      <div><dt>All knowledge bases</dt><dd>{bases.length}</dd></div>
      <div><dt>On sale</dt><dd>{active.length}</dd></div>
      <div><dt>Off sale</dt><dd>{bases.length - active.length}</dd></div>
    </dl>
    <section className="panel stack">
      <h2>My knowledge bases</h2>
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
              {!base.restricted && <Link className={styles.back} href={`/kb-note-edit/new?base=${base.id}`}>New note</Link>}
              <Link href={href} className="btn secondary">Manage knowledge base</Link>
            </div>
          </li>
        })}
      </ul> : <div className={styles.empty}>
        <p className="muted">No knowledge bases yet. Create one to write notes and set subscription prices.</p>
        <Link href="/kb-create" className="btn primary">Create a knowledge base</Link>
      </div>}
    </section>
  </>
}
