import Link from 'next/link'
import { cn } from '@/lib/cn'

import { legalSections, type LegalSection } from './sections'
import { legalVersion } from './version'
import styles from './legal.module.css'

const providerNotices = [
  ['Cloudflare 隐私政策', 'https://www.cloudflare.com/privacypolicy/'],
  ['Resend 隐私政策', 'https://resend.com/legal/privacy-policy'],
  ['使用 Google 账号登录', 'https://support.google.com/accounts/answer/12921417?hl=zh-Hans'],
  ['通过 Apple 登录与隐私', 'https://www.apple.com.cn/legal/privacy/data/zh-cn/sign-in-with-apple/'],
  ['Airwallex 全球隐私政策', 'https://www.airwallex.com/global/terms/privacy-policy'],
] as const

export function LegalDocument({ section }: { section: LegalSection }) {
  return (
    <main className={cn('wrap page', styles.layout)}>
      <article className={cn('panel stack', styles.document)}>
        <header>
          <p className="eyebrow">上线前草案 · 尚未生效 <span>{legalVersion}</span></p>
          <h1>{section.label}</h1>
          <p><strong>{section.text}</strong></p>
          <p className="muted">运营主体、经营地址、联系方式、适用法及生效日期待核实。本稿仅供审阅。</p>
        </header>
        {section.clauses.map(({ heading, paragraphs }) => (
          <section key={heading}>
            <h2>{heading}</h2>
            {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
        {section.id === 'privacy' && (
          <section>
            <h2>服务商公开说明</h2>
            <p>以下链接前往服务商网站，部分为英文。具体适用文本和处理地点仍须按签约主体及地区核实。</p>
            <ul>
              {providerNotices.map(([label, href]) => (
                <li key={href}><a href={href} rel="noreferrer">{label}</a></li>
              ))}
            </ul>
          </section>
        )}
        <footer>
          <Link href="/account/orders">我的订单</Link>
          <Link href="/support">售后与举报记录</Link>
          <Link href="/account/profile">个人资料</Link>
        </footer>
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
