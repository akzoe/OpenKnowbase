import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { viewer } from '@/packages/identity/session'
import { cn } from '@/lib/cn'
import { siteOrigin } from '@/packages/http/origin'
import { catalogLink, discover, loadError, optionsFor, type DiscoveryOptions, type Query } from '@/packages/discovery/search'
import { CardGrid } from './_discovery/cards'
import { DiscoveryEvents } from './_discovery/events'
import styles from './_discovery/discovery.module.css'

export const metadata: Metadata = {
  title: { absolute: 'OpenKnowbase · Knowledge to go' },
  alternates: siteOrigin() ? { canonical: '/' } : undefined,
  description: 'Browse knowledge bases by topic and read public notes for free without signing in. Subscribe to each knowledge base separately. Available terms vary. No automatic renewal.',
}

function Search({ options }: { options: DiscoveryOptions }) {
  return (
    <form id="catalog-search" action="/#explore" role="search" method="get" className={styles.search}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="10.5" cy="10.5" r="7.5" />
        <path d="m16 16 5 5" strokeLinecap="round" />
      </svg>
      <input id="search-knowledge-bases" key={options.q} type="search" name="q" maxLength={80} defaultValue={options.q}
        aria-label="Search knowledge bases by name or description" placeholder="Search by name or description" enterKeyHint="search" />
      {options.category && <input type="hidden" name="category" value={options.category} />}
      {options.sort === 'latest' && <input type="hidden" name="sort" value="latest" />}
      <button type="submit" className="btn">Search</button>
    </form>
  )
}

function CreatorAction({ isCreator, className, children }: { isCreator: boolean; className: string; children: string }) {
  return (
    <Link className={className} href={isCreator ? '/creator-dashboard' : '/creator-onboarding'}>
      {isCreator ? 'Open dashboard' : children}
    </Link>
  )
}

async function Feed({ options, isCreator }: { options: DiscoveryOptions; isCreator: boolean }) {
  const result = await discover(options).catch(() => null)
  if (!result) return (
    <div className={styles.empty} role="alert">
      <h2>{loadError}</h2>
      <a className="btn secondary" href={catalogLink(options)}>Reload knowledge bases</a>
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
        <h2 id="feed-title">{filtered ? 'No matching knowledge bases' : 'No public knowledge bases yet'}</h2>
        {filtered ? (
          <>
            <p>{selectedCategory
              ? `Filtering by “${selectedCategory.name}”. Clear filters to browse all knowledge bases.`
              : category
                ? 'This category is unavailable. Clear filters to see all knowledge bases.'
                : 'Try a shorter search or browse all knowledge bases.'}</p>
            <Link className="btn secondary" href="/" scroll={false} prefetch={false}>Clear search and filters</Link>
          </>
        ) : (
          <>
            <p>Public samples will appear here as creators publish knowledge bases.</p>
            <CreatorAction className="btn primary" isCreator={isCreator}>Become a creator</CreatorAction>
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
          <h2 id="feed-title">{q ? `Results for “${q}”` : 'Discover knowledge bases'}</h2>
          <span className={styles.count} aria-live="polite">{hasUndisplayedMatches ? 'Showing' : 'Total'} {knowledgeBases.length}</span>
        </div>
        <nav className={styles.sort} aria-label="Sort results">
          {([['popular', 'Recommended'], ['latest', 'Recently updated']] as const).map(([value, label]) => (
            <Link key={value} href={link({ sort: value })} scroll={false} prefetch={false}
              aria-current={sort === value ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
      </div>
      <nav className={styles.topics} aria-label="Popular categories">
        {[{ slug: '', name: 'All', color: null }, ...categories].map(({ slug, name, color }) => (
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
        {filtered && <Link href="/" className={styles.reset} scroll={false} prefetch={false}>Clear search and filters</Link>}
      </nav>
      {selectedCategory?.description && <p className="muted">{selectedCategory.description}</p>}
      <CardGrid cards={knowledgeBases} />
      {hasMore && (
        <div className={styles.more}>
          <Link className="btn secondary" prefetch={false} scroll={false} href={link({ page: page + 1 })}>
            Load more knowledge bases
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </Link>
        </div>
      )}
      <div className={styles.features}>
        <section className={styles.feature} aria-labelledby="read-feature">
          <div className={styles.featureCopy}>
            <h2 id="read-feature">Choose your <span>subscription term</span></h2>
            <p>Check the contents for subscriber notes. Each knowledge base lists its available 30-day or 365-day terms and prices.</p>
            <a className="btn" href="#explore">Find a sample</a>
          </div>
          <Image src="/illustrations/reading.svg" alt="" width={480} height={360} unoptimized />
        </section>
        <section className={cn(styles.feature, styles.writeFeature)} aria-labelledby="write-feature">
          <div className={styles.featureCopy}>
            <h2 id="write-feature">Turn your notes into a <span>knowledge base</span></h2>
            <p>Organize notes by topic, choose free samples and publish a knowledge base you can keep updating.</p>
            <CreatorAction className="btn" isCreator={isCreator}>Apply to become a creator</CreatorAction>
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
          <h1>Read first, <span>then subscribe</span></h1>
          <ul className={styles.benefits}>
            <li>Read public notes <strong>free without signing in</strong></li>
            <li>Subscribe by knowledge base <strong>with no automatic renewal</strong></li>
            <li>Sign in to <strong>continue reading</strong> across devices</li>
          </ul>
          <div className="row">
            <a className="btn primary" href="#explore">
              Browse knowledge bases
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M3 10h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
            <CreatorAction className="btn secondary" isCreator={isCreator}>Become a creator</CreatorAction>
          </div>
        </div>
        <Image src="/illustrations/hero.svg" alt="" width={560} height={340} unoptimized preload className={styles.art} />
      </header>
      <section id="explore" aria-label="Browse knowledge bases" className={cn('wrap', styles.feed)}>
        <Search options={options} />
        <Suspense fallback={
          <div role="status" className={styles.loading}>
            Loading contents…
            <div aria-hidden="true" className={styles.grid}><span /><span /><span /></div>
          </div>
        }>
          <Feed options={options} isCreator={isCreator} />
        </Suspense>
      </section>
    </main>
  )
}
