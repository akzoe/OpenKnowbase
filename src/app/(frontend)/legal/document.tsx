import Link from 'next/link'

import { legalSections, type LegalSection } from './sections'
import styles from './legal.module.css'

export function LegalDocument({ section }: { section: LegalSection }) {
  return (
    <main className={`wrap page ${styles.layout}`}>
      <article className={`panel stack ${styles.document}`}>
        <header>
          <p className="eyebrow">版本日期　<time dateTime="2026-08-08">2026 年 8 月 8 日</time></p>
          <h1>{section.label}</h1>
          <p className="muted">{section.summary}</p>
        </header>
        <p>{section.text}</p>
        <footer className="muted">本页由 OpenKnowbase 运营团队维护。</footer>
      </article>
      <nav aria-labelledby="toc-heading" className={styles.directory}>
        <h2 id="toc-heading">条款目录</h2>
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
