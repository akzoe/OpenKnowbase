import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { siteOrigin } from '@/lib/site-origin'
import { catalogLink, discover, loadError, optionsFor, type DiscoveryOptions, type Query } from './_discovery/catalog'
import { CardGrid } from './_discovery/cards'
import { DiscoveryEvents } from './_discovery/events'
import styles from './_discovery/discovery.module.css'

export const metadata: Metadata = {
  title: { absolute: 'OpenKnowbase · 每个人的随身知识库' },
  alternates: siteOrigin() ? { canonical: '/' } : undefined,
  description: '发现独立创作者按主题整理的知识库。公开笔记可免费阅读，订阅可选 30 天或 365 天，到期不自动续费。',
}

function Search({ options }: { options: DiscoveryOptions }) {
  return (
    <form id="catalog-search" action="/#explore" role="search" method="get" className={styles.search}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="10.5" cy="10.5" r="7.5" />
        <path d="m16 16 5 5" strokeLinecap="round" />
      </svg>
      <input id="search-knowledge-bases" key={options.q} type="search" name="q" maxLength={80} defaultValue={options.q}
        aria-label="搜索知识库名称或简介" placeholder="搜索知识库名称或简介" />
      {options.category && <input type="hidden" name="category" value={options.category} />}
      {options.sort === 'latest' && <input type="hidden" name="sort" value="latest" />}
      <button type="submit" className="btn">搜索</button>
    </form>
  )
}

async function Feed({ options }: { options: DiscoveryOptions }) {
  const result = await discover(options).catch(() => null)
  if (!result) return (
    <div className={styles.empty} role="alert">
      <h2>{loadError}</h2>
      <a className="btn secondary" href={catalogLink(options)}>重新加载知识库</a>
    </div>
  )
  const { knowledgeBases, categories, hasMore, selectedCategory } = result
  const { category, q, sort, page } = options
  const filtered = !!(category || q)
  const link = (patch: Partial<DiscoveryOptions>) => catalogLink({ ...options, page: 1, ...patch })
  return (
    <>
      <DiscoveryEvents key={`${category}:${sort}:${page}:${knowledgeBases.map((item) => item.id).join(',')}`}
        resultCount={knowledgeBases.length} />
      <div className={styles.toolbar}>
        <div className={styles.heading}>
          <h2 id="feed-title">{q ? `「${q}」的搜索结果` : '发现知识库'}</h2>
          <span className={styles.count} aria-live="polite">{hasMore ? '已显示' : '共'} {knowledgeBases.length} 个</span>
        </div>
        <nav className={styles.sort} aria-label="结果排序">
          {([['popular', '推荐排序'], ['latest', '最新更新']] as const).map(([value, label]) => (
            <Link key={value} href={link({ sort: value })} scroll={false} prefetch={false}
              aria-current={sort === value ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
      </div>
      <nav className={styles.topics} aria-label="常见分类">
        {[{ slug: '', name: '全部', color: null }, ...categories].map(({ slug, name, color }) => (
          <Link key={slug} href={link({ category: slug })} scroll={false} prefetch={false}
            aria-current={(selectedCategory?.slug ?? category) === slug ? 'page' : undefined}>
            {color && /^#[\da-f]{6}$/i.test(color) && <span className={styles.swatch} style={{ backgroundColor: color }} aria-hidden="true" />}
            {!slug && <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <rect x="1" y="1" width="6" height="6" rx="1.5" /><rect x="9" y="1" width="6" height="6" rx="1.5" />
              <rect x="1" y="9" width="6" height="6" rx="1.5" /><rect x="9" y="9" width="6" height="6" rx="1.5" />
            </svg>}
            {name}
          </Link>
        ))}
        {filtered && <Link href="/" className={styles.reset} scroll={false} prefetch={false}>清除搜索和筛选</Link>}
      </nav>
      {selectedCategory?.description && <p className="muted">{selectedCategory.description}</p>}
      {knowledgeBases.length ? <CardGrid cards={knowledgeBases} /> : (
        <div className={styles.empty}>
          <h3>{filtered ? '没有找到匹配的知识库' : '还没有公开知识库'}</h3>
          <p>{filtered ? '换个关键词，或清除搜索和筛选后再试。' : '创作者公开在售的知识库会显示在这里。'}</p>
          <Link className="btn secondary" href={filtered ? '/' : '/creator-onboarding'}>
            {filtered ? '浏览全部知识库' : '申请成为创作者'}
          </Link>
        </div>
      )}
      {hasMore && (
        <div className={styles.more}>
          <Link className="btn secondary" prefetch={false} scroll={false} href={link({ page: page + 1 })}>
            加载更多知识库
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </Link>
        </div>
      )}
    </>
  )
}

export default async function HomePage({ searchParams }: { searchParams: Promise<Query> }) {
  const options = optionsFor(await searchParams)
  return (
    <main className={styles.home}>
      <header className={styles.hero}>
        <div className={styles.heroVisual}>
          <Image src="/clay/hero.webp" alt="" fill unoptimized preload sizes="100vw" className={styles.art} />
        </div>
        <div className={`wrap ${styles.heroInner}`}>
          <div className={styles.intro}>
            <h1>找你想读的<span>知识库</span></h1>
            <p>独立创作者按主题整理笔记。先读公开笔记，再决定是否订阅。</p>
            <div className="row">
              <a className={`btn primary ${styles.heroPrimary}`} href="#explore">浏览知识库</a>
              <Link className={`btn secondary ${styles.heroSecondary}`} href="/creator-onboarding">成为创作者</Link>
            </div>
          </div>
        </div>
      </header>
      <section id="explore" aria-label="浏览知识库" className={`wrap ${styles.feed}`}>
        <div className={styles.searchBand}>
          <Search options={options} />
        </div>
        <Suspense fallback={<p role="status" className={styles.empty}>正在加载知识库目录…</p>}>
          <Feed options={options} />
        </Suspense>
      </section>
      <div className={`wrap ${styles.features}`}>
        <section className={`${styles.feature} ${styles.readFeature}`} aria-labelledby="read-feature">
          <div className={styles.featureCopy}>
            <h2 id="read-feature">先试读，<span>再订阅</span></h2>
            <p>打开感兴趣的知识库，从公开笔记开始。订阅后可阅读会员笔记。可选期限以各知识库为准，到期不自动续费。</p>
            <a className="btn" href="#explore">查找可试读的知识库</a>
          </div>
          <Image src="/clay/reading.webp" alt="" width={1200} height={900} unoptimized />
        </section>
        <section className={`${styles.feature} ${styles.writeFeature}`} aria-labelledby="write-feature">
          <div className={styles.featureCopy}>
            <h2 id="write-feature">把笔记写成<span>知识库</span></h2>
            <p>按主题整理你的笔记，选出公开试读的篇目，发布一个可以持续更新的知识库。</p>
            <Link className="btn" href="/creator-onboarding">申请成为创作者</Link>
          </div>
          <Image src="/clay/publishing.webp" alt="" width={1200} height={900} unoptimized />
        </section>
      </div>
    </main>
  )
}
