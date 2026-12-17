import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { viewer } from '@/packages/identity/session'
import { noteMetadata, parseNoteId, publicNoteOffer, readNote } from '@/packages/reading/note'
import { cn } from '@/lib/cn'
import { siteOrigin } from '@/packages/http/origin'
import { RecentReading } from './RecentReading'
import styles from './reading.module.css'

type Props = { params: Promise<{ id: string }> }

function articleUrl(id: number) {
  const origin = siteOrigin()
  return origin ? `${origin}/kb-note/${id}` : undefined
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = parseNoteId((await params).id)
  const meta = id ? await noteMetadata(id) : null
  if (!id || !meta?.indexable) {
    return {
      title: meta?.title || 'Knowledge base note',
      description: 'A knowledge base note on OpenKnowbase.',
      robots: { index: false, follow: false },
    }
  }
  const url = articleUrl(id)
  const title = meta.title
  const description = meta.description || 'A knowledge base note on OpenKnowbase.'
  return {
    title, description,
    alternates: url ? { canonical: url } : undefined,
    openGraph: { type: 'article', title, description, url },
  }
}

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'Asia/Shanghai' })
const priceFormat = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'CNY',
})

export default async function NotePage({ params }: Props) {
  const id = parseNoteId((await params).id)
  if (!id) notFound()
  const note = await readNote(id)
  if (!note) notFound()
  if (note.deliveryKind === 'temporarily_restricted') {
    return (
      <main className={cn('wrap page stack', styles.reading, styles.unavailable)}>
        <h1>Content unavailable</h1>
        <p>Try again later. Your subscriptions and orders are unaffected.</p>
        <div className={cn('row', styles.actions)}>
          <Link className="btn primary" href="/account/library">My library</Link>
          <Link className="btn secondary" href="/">Back to home</Link>
        </div>
      </main>
    )
  }

  const user = await viewer()
  const meta = await noteMetadata(id)
  const url = articleUrl(id)
  const path = `/kb-note/${id}`
  const profile = note.deliveryKind === 'full' && note.isOwner
    ? `/creator-products/${note.kb_id}`
    : `/kb-profile/${note.kb_id}`
  const { navigation } = note
  const locked = note.deliveryKind === 'locked_preview'
  const sample = !locked && !note.isOwner && meta?.indexable ? await publicNoteOffer(note.kb_id) : null
  const offers = locked ? note.offers : sample?.offers
  const destination = sample ? `/kb-note/${sample.id}` : path
  const label = locked ? 'Subscribers only' : note.status === 'draft' ? 'Draft' : note.status === 'withdrawn'
    ? 'Withdrawn' : note.accessLevel === 'public' ? 'Public' : 'Unlocked'
  const article = meta?.indexable && {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: meta.title, description: meta.description, url, mainEntityOfPage: url,
  }
  return (
    <main className={cn('wrap page', styles.reading, locked && styles.locked)}>
      {article && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(article).replace(/</g, '\\u003c') }}
        />
      )}
      <nav aria-label="Note navigation" className={styles.crumbs}>
        <ol>
          <li><Link href={profile}>{note.kb.title}</Link></li>
          <li><Link href={path} prefetch={false} aria-current="page">Note</Link></li>
        </ol>
      </nav>
      <div className={styles.layout}>
        <article aria-labelledby="note-title" className={styles.article}>
          <header>
            <div className={cn('row', styles.meta)}>
              <span>{label}</span>
              {!locked && (
                <time dateTime={note.updated_at}>Updated {dateFormat.format(new Date(note.updated_at))}</time>
              )}
              {!locked && note.isOwner && note.status !== 'withdrawn' && (
                <Link href={`/kb-note-edit/${id}`}>Edit note</Link>
              )}
            </div>
            <h1 id="note-title">{note.title}</h1>
          </header>
          {locked ? (
            <section className={styles.excerpt} aria-labelledby="summary-title">
              <h2 id="summary-title">Summary</h2>
              <p>{note.excerpt || 'No public summary available.'}</p>
            </section>
          ) : (
            <div className={styles.body}>
              {note.content ? note.content.split(/\r?\n\s*\r?\n/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              )) : <p>This note has no text yet.<Link href={profile}>{note.isOwner ? 'Manage knowledge base' : 'View contents'}</Link></p>}
            </div>
          )}
          {!locked && user && !note.isOwner && <RecentReading key={id} id={id} />}
          {(locked || note.status !== 'draft') && <Link className={styles.report} href={`/support?note=${id}`} prefetch={false}>Report note</Link>}
        </article>
        {offers && (
          <aside className={cn('panel stack', styles.offer)} aria-labelledby="reading-status">
            {offers.length ? (
              <>
                <h2 id="reading-status">{sample ? `Continue with “${sample.title}”` : 'Subscribe to read the full note'}</h2>
                <p>Subscribe to “{note.kb.title}” to read subscriber notes. Access ends when the term expires, with no automatic renewal.</p>
                <ul>
                  {offers.map(({ termDays, amount }) => (
                    <li key={termDays}><span>{termDays} days</span><strong>{priceFormat.format(amount / 100)}</strong></li>
                  ))}
                </ul>
                <Link className={cn('btn primary', styles.offerCta)} prefetch={false} href={`/checkout/${note.kb_id}?returnTo=${encodeURIComponent(destination)}`}>
                  Subscribe
                </Link>
              </>
            ) : (
              <>
                <h2 id="reading-status">Subscriptions unavailable</h2>
                <p>Current subscribers can still read this note. You can also go back to the contents.</p>
                <Link className={cn('btn secondary', styles.offerCta)} href={profile}>View contents</Link>
              </>
            )}
            {!user && <Link className={styles.login} href={`/login?returnTo=${encodeURIComponent(destination)}`}>Already subscribed? Sign in to read</Link>}
          </aside>
        )}
      </div>
      {(navigation?.previousNoteId || navigation?.nextNoteId) && (
        <nav aria-label="Browse notes" className={styles.adjacent}>
          {navigation.previousNoteId && (
            <Link href={`/kb-note/${navigation.previousNoteId}`} prefetch={false} rel="prev">
              <span>Previous note</span>{navigation.previousTitle}
            </Link>
          )}
          {navigation.nextNoteId && (
            <Link href={`/kb-note/${navigation.nextNoteId}`} prefetch={false} rel="next">
              <span>Next note</span>{navigation.nextTitle}
            </Link>
          )}
        </nav>
      )}
    </main>
  )
}
