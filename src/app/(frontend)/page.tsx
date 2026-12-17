import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { viewer } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { siteOrigin } from '@/lib/site-origin'
import { catalogLink, discover, loadError, optionsFor, type DiscoveryOptions, type Query } from './_discovery/catalog'
import { CardGrid } from './_discovery/cards'
import { DiscoveryEvents } from './_discovery/events'
import styles from './_discovery/discovery.module.css'

export const metadata: Metadata = {
  title: { absolute: 'OpenKnowbase · 每个人的随身知识库' },
  alternates: siteOrigin() ? { canonical: '/' } : undefined,
  description: '按主题浏览知识库，免登录免费阅读公开笔记。订阅按知识库单独购买，期限以各知识库选项为准，到期不自动续费。',
}

function Search({ options }: { options: DiscoveryOptions }) {
  return (
    <form id="catalog-search" action="/#explore" role="search" method="get" className={styles.search}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="10.5" cy="10.5" r="7.5" />
        <path d="m16 16 5 5" strokeLinecap="round" />
      </svg>
      <input id="search-knowledge-bases" key={options.q} type="search" name="q" maxLength={80} defaultValue={options.q}
        aria-label="搜索知识库名称或简介" placeholder="搜索名称或简介" enterKeyHint="search" />
      {options.category && <input type="hidden" name="category" value={options.category} />}
      {options.sort === 'latest' && <input type="hidden" name="sort" value="latest" />}
      <button type="submit" className="btn">搜索</button>
    </form>
  )
}

function CreatorAction({ isCreator, className, children }: { isCreator: boolean; className: string; children: string }) {
  return (
    <Link className={className} href={isCreator ? '/creator-dashboard' : '/creator-onboarding'}>
      {isCreator ? '进入工作台' : children}
    </Link>
  )
}

async function Feed({ options, isCreator }: { options: DiscoveryOptions; isCreator: boolean }) {
  const result = await discover(options).catch(() => null)
  if (!result) return (
    <div className={styles.empty} role="alert">
      <h2>{loadError}</h2>
      <a className="btn secondary" href={catalogLink(options)}>重新加载知识库</a>
    </div>
  )
  const { knowledgeBases, categories, hasUndisplayedMatches, hasMore, selectedCategory } = result
  const { category, q, sort, page } = options
  const filtered = !!(category || q)
  const events = (
    <DiscoveryEvents key={`${category}:${sort}:${page}:${knowledgeBases.map((item) => item.id).join(',')}`}
      resultCount={knowledgeBases.length} />
  )
  if (!knowledgeBases.length) return (
    <>
      {events}
      <div className={styles.empty}>
        <h2 id="feed-title">{filtered ? '没有找到匹配的知识库' : '还没有公开知识库'}</h2>
        {filtered ? (
          <>
            <p>{selectedCategory
              ? `当前分类为「${selectedCategory.name}」。清除筛选后可浏览全部知识库。`
              : category
                ? '当前分类不可用，清除筛选后可浏览全部知识库。'
                : '试试更短的关键词，或查看全部知识库。'}</p>
            <Link className="btn secondary" href="/" scroll={false} prefetch={false}>清除搜索和筛选</Link>
          </>
        ) : (
          <>
            <p>创作者发布知识库后，你就能在这里试读公开笔记。</p>
            <CreatorAction className="btn primary" isCreator={isCreator}>申请成为创作者</CreatorAction>
          </>
        )}
      </div>
    </>
  )
  const link = (patch: Partial<DiscoveryOptions>) => catalogLink({ ...options, page: 1, ...patch })
  return (
    <>
      {events}
      <div className={styles.toolbar}>
        <div className={styles.heading}>
          <h2 id="feed-title">{q ? `「${q}」的搜索结果` : '发现知识库'}</h2>
          <span className={styles.count} aria-live="polite">{hasUndisplayedMatches ? '已显示' : '共'} {knowledgeBases.length} 个</span>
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
      <CardGrid cards={knowledgeBases} />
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
      <div className={styles.features}>
        <section className={styles.feature} aria-labelledby="read-feature">
          <div className={styles.featureCopy}>
            <h2 id="read-feature">按需选择<span>订阅期限</span></h2>
            <p>从目录查看哪些笔记需要订阅。订阅期限有 30 天或 365 天，具体选项和价格以各知识库页面为准。</p>
            <a className="btn" href="#explore">查找可试读的知识库</a>
          </div>
          <Image src="/illustrations/reading.svg" alt="" width={480} height={360} unoptimized />
        </section>
        <section className={cn(styles.feature, styles.writeFeature)} aria-labelledby="write-feature">
          <div className={styles.featureCopy}>
            <h2 id="write-feature">把笔记写成<span>知识库</span></h2>
            <p>按主题整理你的笔记，选出公开试读的篇目，发布一个可以持续更新的知识库。</p>
            <CreatorAction className="btn" isCreator={isCreator}>申请成为创作者</CreatorAction>
          </div>
          <Image src="/illustrations/publishing.svg" alt="" width={480} height={360} unoptimized />
        </section>
      </div>
    </>
  )
}

export default async function HomePage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, viewer()])
  const options = optionsFor(query)
  const isCreator = user?.role === 'creator'
  return (
    <main className={styles.home}>
      <header className={cn('wrap', styles.hero)}>
        <div className={styles.intro}>
          <h1>先试读，<span>再订阅</span></h1>
          <ul className={styles.benefits}>
            <li>无需登录，<strong>公开笔记免费读</strong></li>
            <li>按知识库订阅，<strong>到期不自动续费</strong></li>
            <li>登录后可<strong>跨设备续读</strong>会员笔记</li>
          </ul>
          <div className="row">
            <a className="btn primary" href="#explore">
              浏览知识库
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M3 10h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
            <CreatorAction className="btn secondary" isCreator={isCreator}>成为创作者</CreatorAction>
          </div>
        </div>
        <Image src="/illustrations/hero.svg" alt="" width={560} height={340} unoptimized preload className={styles.art} />
      </header>
      <section id="explore" aria-label="浏览知识库" className={cn('wrap', styles.feed)}>
        <Search options={options} />
        <Suspense fallback={
          <div role="status" className={styles.loading}>
            正在加载知识库目录…
            <div aria-hidden="true" className={styles.grid}><span /><span /><span /></div>
          </div>
        }>
          <Feed options={options} isCreator={isCreator} />
        </Suspense>
      </section>
    </main>
  )
}
