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
  const guide = 'guide' in section
  return (
    <main className={cn('wrap page', styles.layout)}>
      <article className={cn('panel stack', styles.document)}>
        <header>
          {!guide && <p className="eyebrow">上线前草案 · 尚未生效 <span>{legalVersion}</span></p>}
          <h1>{section.label}</h1>
          <p><strong>{section.text}</strong></p>
          <p className="muted">责任主体为 OpenKnowbase。{!guide && '经营地址、适用法及生效日期待核实。本稿仅供审阅。'}</p>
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
            <h2>浏览器存储与服务商</h2>
            <p>在<Link href="/legal/cookies">《Cookie 政策》</Link>中查看有效期、清除方法及对登录和支付的影响。</p>
            <p>以下链接前往服务商网站，部分为英文。具体适用文本和处理地点仍须按签约主体及地区核实。</p>
            <ul>
              {providerNotices.map(([label, href]) => (
                <li key={href}><a href={href} rel="noreferrer">{label}</a></li>
              ))}
            </ul>
          </section>
        )}
        {section.id !== 'contact' && (
          <footer>
            <Link href="/legal/contact">联系我们</Link>
            <Link href="/support">售后与举报记录</Link>
            {section.id === 'cookies' && <Link href="/legal/privacy">隐私政策</Link>}
            {section.id === 'privacy' && <Link href="/account/profile">个人资料</Link>}
            {section.id === 'payment' && <Link href="/account/orders">我的订单</Link>}
          </footer>
        )}
      </article>
      <nav aria-labelledby="toc-heading" className={styles.directory}>
        <h2 id="toc-heading">法律与帮助</h2>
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
