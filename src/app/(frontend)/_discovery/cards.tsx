import Image from 'next/image'
import Link from 'next/link'
import { price, type CardData } from '@/packages/discovery/search'
import styles from './discovery.module.css'

export function Cover({ src, eager = false }: { src: string | null; eager?: boolean }) {
  return (
    <Image unoptimized alt="" width={720} height={324} src={src ?? '/covers/reading.svg'}
      loading={eager ? 'eager' : 'lazy'} className={styles.cover} />
  )
}

export function CreatorLink({ author }: { author: { username: string; displayName: string } | null }) {
  if (!author) return <span className="muted">Creator</span>
  return (
    <Link className={styles.author} href={`/creator-profile/${encodeURIComponent(author.username)}`} prefetch={false}>
      <span aria-hidden="true" className={styles.initial}>{Array.from(author.displayName)[0]}</span>
      <span>{author.displayName}</span>
    </Link>
  )
}

export function BackLink() {
  return <Link className={styles.back} href="/#explore">
    <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
      <path d="M16 9H2m6-6L2 9l6 6" />
    </svg>
    Discover knowledge bases
  </Link>
}

export function CardGrid({ cards, authorPage = false }: { cards: CardData[]; authorPage?: boolean }) {
  return (
    <div className={styles.grid}>
      {cards.map((card, index) => (
        <article key={card.id} className={styles.card}>
          <Cover src={card.coverImage} eager={index < 3} />
          <div className={styles.cardTitle}>
            <h3><Link href={`/kb-profile/${card.id}`} data-base-id={card.id} prefetch={false}>{card.title}</Link></h3>
            <span className={styles.topic}>{card.category}</span>
          </div>
          <div className={styles.cardCopy}>
            <p className={styles.excerpt}>{card.description}</p>
            {card.publicNote && (
              <Link className={styles.sample} href={`/kb-note/${card.publicNote.id}`} data-base-id={card.id} prefetch={false}>
                <span>Read a sample</span><span>“{card.publicNote.title}”</span>
              </Link>
            )}
          </div>
          <div className={styles.cardFoot}>
            {authorPage ? <span className={styles.noteCount}>{card.noteCount} {card.noteCount === 1 ? 'note' : 'notes'}</span> : <CreatorLink author={card.user} />}
            <span className={styles.price}>
              {card.viewerOwnsKnowledgeBase ? 'My creations' : card.readerGrantCurrent ? 'Subscribed' : card.purchaseHint ? (
                <><strong>{price(card.purchaseHint.priceMinorUnits)}</strong> and up</>
              ) : 'Subscriptions unavailable'}
            </span>
          </div>
        </article>
      ))}
    </div>
  )
}
