import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CreatorError, type ProductDraft } from '@/packages/publishing/author'
import type { KnowledgeBase } from '@/payload-types'
import styles from './creator.module.css'

export function pageID(raw: string | undefined) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) notFound()
  return Number(raw)
}

export function missing(error: unknown): never {
  if (error instanceof CreatorError) notFound()
  throw error
}

export function Back({ id }: { id?: number }) {
  return <Link className={styles.back} href={id ? `/creator-products/${id}` : '/creator-dashboard'}>
    <span aria-hidden="true">←</span> {id ? 'Back to knowledge base' : 'Creator dashboard'}
  </Link>
}

export function SaleState({ base }: { base: KnowledgeBase }) {
  const state = base.restricted ? 'Access restricted' : base.saleBlocked ? 'Sales suspended'
    : !base.effectiveVersion ? 'Unlisted' : base.saleStatus === 'active' ? 'On sale' : 'Sales stopped'
  const tone = base.restricted ? 'restricted' : base.saleBlocked ? 'blocked'
    : !base.effectiveVersion ? 'draft' : base.saleStatus === 'active' ? 'active' : 'stopped'
  return <span className={styles.tag} data-state={tone}>{state}</span>
}

export function terms(product: ProductDraft) {
  return ([30, 365] as const).flatMap(days => {
    const price = product[`price${days}`]
    return price ? [`${days} days · ¥${(price / 100).toFixed(2)}`] : []
  }).join(' · ') || 'No price set'
}

export function ProductInputs({ draft }: { draft?: ProductDraft }) {
  return <>
    <label className="field" htmlFor="title">Knowledge base name
      <input required id="title" name="title" maxLength={120} defaultValue={draft?.title} />
    </label>
    <label className="field" htmlFor="description">Description
      <textarea required id="description" name="description" maxLength={3000} rows={5}
        placeholder="Describe the audience, topics and update schedule" defaultValue={draft?.description} />
    </label>
    <label className="field" htmlFor="category">Category
      <input required id="category" name="category" maxLength={40} defaultValue={draft?.category} />
    </label>
    <fieldset className={styles.group}>
      <legend>Subscription price</legend>
      <p className="muted" id="price-hint">Use up to two decimal places. Enter 0 for an unavailable duration. Set at least one price above 0 before submitting.</p>
      <div className={styles.prices}>
        {([30, 365] as const).map(days => {
          const name = `price${days}` as const
          return <label key={name} className="field" htmlFor={name}>{days} days (CNY)
            <input id={name} name={name} required inputMode="decimal" aria-describedby="price-hint"
              pattern="[0-9]+([.][0-9]{1,2})?" title="Enter a nonnegative price with up to two decimal places"
              defaultValue={draft ? (draft[name] / 100).toFixed(2) : '0'} />
          </label>
        })}
      </div>
    </fieldset>
  </>
}
