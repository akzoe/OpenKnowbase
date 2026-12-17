import Link from 'next/link'
import { cn } from '@/lib/cn'

import { legalSections, type LegalSection } from '@/packages/legal/documents'
import { legalVersion } from '@/packages/legal/version'
import styles from './legal.module.css'

const providerNotices = [
  ['Cloudflare Privacy Policy', 'https://www.cloudflare.com/privacypolicy/'],
  ['Resend Privacy Policy', 'https://resend.com/legal/privacy-policy'],
  ['Sign in with Google', 'https://support.google.com/accounts/answer/12921417?hl=en'],
  ['Sign in with Apple and Privacy', 'https://www.apple.com/legal/privacy/data/en/sign-in-with-apple/'],
  ['Airwallex Global Privacy Policy', 'https://www.airwallex.com/global/terms/privacy-policy'],
] as const

export function LegalDocument({ section }: { section: LegalSection }) {
  const guide = 'guide' in section
  return (
    <main className={cn('wrap page', styles.layout)}>
      <article className={cn('panel stack', styles.document)}>
        <header>
          {!guide && <p className="eyebrow">Pre-launch draft · Not yet in effect <span>{legalVersion}</span></p>}
          <h1>{section.label}</h1>
          <p><strong>{section.text}</strong></p>
          <p className="muted">OpenKnowbase is responsible for this service.{!guide && ' The business address, governing law and effective date are pending verification. This draft is for review only.'}</p>
        </header>
        {section.clauses.map((clause) => (
          <section key={clause.heading}>
            <h2>{clause.heading}</h2>
            {clause.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            {'links' in clause && (
              <div className="row">
                {clause.links.map(([label, href]) => <Link key={href} href={href}>{label}</Link>)}
              </div>
            )}
          </section>
        ))}
        {section.id === 'privacy' && (
          <section>
            <h2>Browser storage and service providers</h2>
            <p>See <Link href="/legal/cookies">the Cookie Policy</Link> for expiry times, removal instructions and effects on sign-in and payments.</p>
            <p>The links below open provider websites. The applicable terms and processing locations still need verification for each contracting entity and region.</p>
            <ul>
              {providerNotices.map(([label, href]) => (
                <li key={href}><a href={href} rel="noreferrer">{label}</a></li>
              ))}
            </ul>
          </section>
        )}
        {section.id !== 'contact' && (
          <footer>
            <Link href="/legal/contact">Contact</Link>
            <Link href="/support">Support requests and reports</Link>
            {section.id === 'cookies' && <Link href="/legal/privacy">Privacy Policy</Link>}
            {section.id === 'privacy' && <Link href="/account/profile">Profile</Link>}
            {section.id === 'payment' && <Link href="/account/orders">My orders</Link>}
          </footer>
        )}
      </article>
      <nav aria-labelledby="toc-heading" className={styles.directory}>
        <h2 id="toc-heading">Legal and help</h2>
        <ol>
          {legalSections.map(({ id, label, summary }, index) => (
            <li key={id}>
              <Link href={`/legal/${id}`} aria-current={section.id === id ? 'page' : undefined} aria-label={label}>
                <span aria-hidden="true">0{index + 1}</span>
                <div>
                  <strong>{label}</strong>
                  <p className="muted">{summary}</p>
                </div>
              </Link>
            </li>
          ))}
        </ol>
      </nav>
    </main>
  )
}
