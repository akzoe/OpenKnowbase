import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { getCreatorByUsername, listBases } from '@/lib/catalog'
import { cn } from '@/lib/cn'
import { siteOrigin } from '@/lib/site-origin'
import { BackLink, CardGrid } from '../../_discovery/cards'
import { cardsFor, creatorId } from '../../_discovery/catalog'
import styles from './profile.module.css'

type Props = { params: Promise<{ username: string }> }

const fetchAuthor = cache(async (username: string) => {
  if (!username || username.length > 100) notFound()
  const author = await getCreatorByUsername(username)
  if (!author) notFound()
  return author
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const author = await fetchAuthor((await params).username)
  const origin = siteOrigin()
  return {
    title: `${author.displayName}’s knowledge bases`,
    description: author.bio.slice(0, 150) || `${author.displayName}’s creator page on OpenKnowbase.`,
    alternates: origin ? { canonical: `${origin}/creator-profile/${encodeURIComponent(author.username)}` } : undefined,
  }
}

export default async function AuthorPage({ params }: Props) {
  const author = await fetchAuthor((await params).username)
  const bases = (await listBases()).filter((base) => creatorId(base) === author.id)
  const cards = await cardsFor(bases)
  return (
    <main className={cn('wrap', styles.profile)}>
      <div className={styles.backRow}><BackLink /></div>
      <header className={styles.bio}>
        <span className={styles.seal} aria-hidden="true">{Array.from(author.displayName)[0]}</span>
        <div className={styles.bioBody}>
          <div className={styles.identity}>
            <h1>{author.displayName}</h1>
            <span className={styles.handle}>@{author.username}</span>
          </div>
          {author.bio && <p className={styles.bioText}>{author.bio}</p>}
        </div>
      </header>
      <section className={styles.feed}>
        <div className={styles.sectionHead}><h2>Knowledge bases</h2><span className={styles.count}>{cards.length}</span></div>
        {cards.length ? <CardGrid cards={cards} authorPage /> : (
          <div className={styles.empty}>
            <h3>No public knowledge bases yet</h3>
            <Link className="btn secondary" href="/#explore">Browse other knowledge bases</Link>
          </div>
        )}
      </section>
    </main>
  )
}
