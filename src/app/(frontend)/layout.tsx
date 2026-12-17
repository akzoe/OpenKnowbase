import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { viewer } from '@/lib/auth'
import { siteOrigin } from '@/lib/site-origin'
import { legalSections } from './legal/sections'
import { Navigation } from './nav'
import './styles.css'

const slogan = '每个人的随身知识库'
const origin = siteOrigin()

export const metadata: Metadata = {
  metadataBase: origin ? new URL(origin) : null,
  title: { default: `OpenKnowbase · ${slogan}`, template: '%s · OpenKnowbase' },
  description: `${slogan}。独立创作者按主题整理笔记。你可以先读公开笔记，再决定是否订阅。`,
  icons: { icon: '/openknowbase.svg' },
}

function Brand() {
  return (
    <Link href="/" className="site-brand" lang="en">
      <Image src="/openknowbase.svg" width={32} height={32} alt="" unoptimized />
      OpenKnowbase
    </Link>
  )
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await viewer()

  return (
    <html lang="zh-CN" className="okb">
      <body>
        <header className="site-header">
          <a className="site-skip btn" href="#content">跳至主要内容</a>
          <div className="wrap site-masthead">
            <Brand />
            <Navigation role={user?.role} />
          </div>
        </header>
        <div id="content" tabIndex={-1}>{children}</div>
        <footer className="site-footer">
          <div className="wrap site-colophon">
            <div>
              <Brand />
              <p>{slogan}</p>
            </div>
            <div>
              <h2 id="footer-discover">浏览与账户</h2>
              <nav aria-labelledby="footer-discover">
                <Link href="/#explore">浏览知识库</Link>
                <Link href="/account">读者账户</Link>
                <Link href="/orders/lookup">查询订单</Link>
                <Link href="/creator-onboarding">创作者申请</Link>
              </nav>
            </div>
            <div>
              <h2 id="footer-legal">法律与帮助</h2>
              <nav aria-labelledby="footer-legal">
                {legalSections.map(({ id, label }) => (
                  <Link key={id} href={`/legal/${id}`}>{label}</Link>
                ))}
              </nav>
            </div>
            <small className="site-copyright" lang="en">© OpenKnowbase</small>
          </div>
        </footer>
      </body>
    </html>
  )
}
