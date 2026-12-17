import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { activeGrant, getBase, getCreator, listNotes, type NotePreview } from '@/lib/catalog'
import { cn } from '@/lib/cn'
import { safeReturnTo } from '@/lib/identity'
import { guestGrant } from '@/lib/order-proof'
import { siteOrigin } from '@/lib/site-origin'
import { BackLink, Cover, CreatorLink } from '../../_discovery/cards'
import { coverPath, creatorId, price, termsFor, type Query } from '../../_discovery/catalog'
import styles from './profile.module.css'

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Query> }

async function product(id: string) {
  if (!/^[1-9]\d*$/.test(id)) notFound()
  const base = await getBase(Number(id))
  if (!base) notFound()
  return base
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const base = await product((await params).id)
  if (!termsFor(base).length) return { title: '知识库详情', robots: { index: false } }
  const origin = siteOrigin()
  const description = base.description.slice(0, 150)
  return {
    title: base.title,
    description,
    alternates: origin ? { canonical: `${origin}/kb-profile/${base.id}` } : undefined,
    openGraph: { title: base.title, description, type: 'website' },
  }
}

function Directory({ notes, hasAccess }: { notes: NotePreview[]; hasAccess: boolean }) {
  return (
    <section aria-labelledby="contents-title" className={styles.directory}>
      <div className={styles.sectionHead}>
        <h2 id="contents-title">知识库目录</h2>
        <span className={styles.count}>共 {notes.length} 篇笔记</span>
      </div>
      {!notes.length && (
        <div className={styles.emptyText}>
          <p>这个知识库还没有可读的笔记。</p>
          <Link className="btn secondary" href="/#explore">浏览其他知识库</Link>
        </div>
      )}
      <ol className={styles.list}>
        {notes.map((note, index) => {
          const locked = !hasAccess && note.audience === 'members'
          return (
            <li key={note.id}>
              <Link href={`/kb-note/${note.id}`} prefetch={false} className={styles.note}>
                <span aria-hidden="true" className={styles.index}>{String(index + 1).padStart(2, '0')}</span>
                <div className={styles.noteBody}>
                  <h3 className={styles.noteTitle}>{note.title}</h3>
                  {note.summary && <p className={styles.excerpt}>{note.summary}</p>}
                </div>
                <span className={cn(styles.status, locked ? styles.locked : styles.open)}>
                  {locked && <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <rect x="3" y="7" width="10" height="8" rx="2" /><path d="M5 7V5a3 3 0 0 1 6 0v2M8 10v2" />
                  </svg>}
                  {locked ? '需订阅' : note.audience === 'public' ? '免费公开' : '可阅读'}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default async function ProductPage({ params, searchParams }: Props) {
  const base = await product((await params).id)
  const [query, notes, author, user] = await Promise.all([
    searchParams, listNotes(base.id), getCreator(creatorId(base)), viewer(),
  ])
  const owner = user?.role === 'creator' && user.id === creatorId(base)
  const grant = user ? await activeGrant(user.id, base.id) : await guestGrant(base.id)
  const terms = termsFor(base)
  const self = `/kb-profile/${base.id}`
  const returnTo = safeReturnTo(query.returnTo, self)
  const requested = notes.find((note) => returnTo.split(/[?#]/, 1)[0] === `/kb-note/${note.id}`)
  const memberNote = notes.find((note) => note.audience === 'members')
  const firstNote = requested ?? memberNote ?? notes[0]
  const destination = requested?.audience === 'members' ? returnTo : memberNote ? `/kb-note/${memberNote.id}` : self
  return (
    <main className={cn('wrap', styles.profile)}>
      <div className={styles.backRow}><BackLink /></div>
      <header className={styles.overview}>
        <div className={styles.intro}>
          <span className={styles.topic}>{base.category}</span>
          <h1>{base.title}</h1>
          <p className={styles.description}>{base.description}</p>
          <div className={styles.byline}><CreatorLink author={author} /></div>
        </div>
        <figure className={styles.coverFrame}>
          <Cover src={coverPath(base.cover)} eager />
        </figure>
      </header>
      <div className={styles.detail}>
        <Directory notes={notes} hasAccess={owner || !!grant} />
        <aside className={cn('panel', styles.purchase)} id="purchase">
          {owner ? (
            <>
              <h2>这是你的知识库</h2>
              <Link className={cn('btn primary', styles.cta)} href={`/creator-products/${base.id}`}>管理销售</Link>
            </>
          ) : grant ? (
            <>
              <h2>订阅有效</h2>
              <p>{firstNote ? '你可以直接阅读目录中的笔记。' : '创作者发布新笔记后，你可以在这里阅读。'}</p>
              {firstNote && (
                <Link className={cn('btn primary', styles.cta)} prefetch={false} href={`/kb-note/${firstNote.id}`}>
                  {requested ? '继续阅读' : '开始阅读'}
                </Link>
              )}
            </>
          ) : terms.length && author ? (
            <>
              <h2>订阅时长</h2>
              <dl className={styles.terms}>
                {terms.map((term) => (
                  <div key={term.termDays} className={styles.term}>
                    <dt>{term.termDays} 天</dt><dd>{price(term.priceMinorUnits)}</dd>
                  </div>
                ))}
              </dl>
              <p>订阅期间可阅读本知识库的订阅笔记。到期即止，不自动续费。</p>
              <Link className={cn('btn primary', styles.cta)} prefetch={false} href={`/checkout/${base.id}?returnTo=${encodeURIComponent(destination)}`}>订阅此知识库</Link>
              {!user && <Link href={`/login?returnTo=${encodeURIComponent(self)}`} className={styles.login}>已订阅？登录查看</Link>}
            </>
          ) : (
            <>
              <h2>暂不提供订阅</h2>
              <p>{notes.some((note) => note.audience === 'public') ? '公开笔记可直接阅读。' : '这个知识库暂不接受新的订阅。'}</p>
              <a className={cn('btn secondary', styles.cta)} href="#contents-title">查看目录</a>
            </>
          )}
        </aside>
      </div>
    </main>
  )
}
