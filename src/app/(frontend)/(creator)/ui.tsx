import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CreatorError, type ProductDraft } from '@/lib/creator'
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
    <span aria-hidden="true">←</span> {id ? '返回知识库' : '创作工作台'}
  </Link>
}

export function SaleState({ base }: { base: KnowledgeBase }) {
  const state = base.restricted ? '已限制访问' : base.saleBlocked ? '平台停售'
    : !base.effectiveVersion ? '未上架' : base.saleStatus === 'active' ? '在售' : '已停售'
  const tone = base.restricted ? 'restricted' : base.saleBlocked ? 'blocked'
    : !base.effectiveVersion ? 'draft' : base.saleStatus === 'active' ? 'active' : 'stopped'
  return <span className={styles.tag} data-state={tone}>{state}</span>
}

export function terms(product: ProductDraft) {
  return ([30, 365] as const).flatMap(days => {
    const price = product[`price${days}`]
    return price ? [`${days} 天 ¥${(price / 100).toFixed(2)}`] : []
  }).join(' · ') || '未设置价格'
}

export function ProductInputs({ draft }: { draft?: ProductDraft }) {
  return <>
    <label className="field" htmlFor="title">知识库名称
      <input required id="title" name="title" maxLength={120} defaultValue={draft?.title} />
    </label>
    <label className="field" htmlFor="description">简介
      <textarea required id="description" name="description" maxLength={3000} rows={5}
        placeholder="介绍适合的读者、收录内容与更新计划" defaultValue={draft?.description} />
    </label>
    <label className="field" htmlFor="category">分类
      <input required id="category" name="category" maxLength={40} defaultValue={draft?.category} />
    </label>
    <fieldset className={styles.group}>
      <legend>订阅价格</legend>
      <p className="muted" id="price-hint">价格最多保留两位小数。不提供的时长填 0。送审时至少一项价格要大于 0。</p>
      <div className={styles.prices}>
        {([30, 365] as const).map(days => {
          const name = `price${days}` as const
          return <label key={name} className="field" htmlFor={name}>{days} 天（元）
            <input id={name} name={name} required inputMode="decimal" aria-describedby="price-hint"
              pattern="[0-9]+([.][0-9]{1,2})?" title="请填写非负价格，最多两位小数"
              defaultValue={draft ? (draft[name] / 100).toFixed(2) : '0'} />
          </label>
        })}
      </div>
    </fieldset>
  </>
}
