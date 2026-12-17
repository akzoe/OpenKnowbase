'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useAdminRoute } from './useAdminRoute'
import type { ReactNode } from 'react'
import type { User } from '@/payload-types'
import type { LegalSection } from '@/packages/legal/documents'
import { Navigation } from './nav'

const adminLabels: Record<LegalSection['id'], string> = {
  terms: '服务条款', privacy: '隐私政策', cookies: 'Cookie 政策', copyright: '版权声明',
  creator: '创作者协议', payment: '支付与退款说明', contact: '联系我们', about: '关于我们',
}

function Brand() {
  return (
    <Link href="/" className="site-brand" lang="en">
      <Image src="/openknowbase.svg" width={32} height={32} alt="" unoptimized />
      OpenKnowbase
    </Link>
  )
}

export function SiteShell({ children, role, slogan, links }: {
  children: ReactNode
  role?: User['role']
  slogan: string
  links: Pick<LegalSection, 'id' | 'label'>[]
}) {
  const admin = useAdminRoute()

  return (
    <html lang={admin ? 'zh-CN' : 'en'} className="okb">
      <body>
        <header className="site-header">
          <a className="site-skip btn" href="#content">{admin ? '跳至主要内容' : 'Skip to main content'}</a>
          <div className="wrap site-masthead">
            <Brand />
            <Navigation role={role} admin={admin} />
          </div>
        </header>
        <div id="content" tabIndex={-1}>{children}</div>
        <footer className="site-footer">
          <div className="wrap site-colophon">
            <div>
              <Brand />
              <p>{admin ? '每个人的随身知识库' : slogan}</p>
            </div>
            <div>
              <h2 id="footer-discover">{admin ? '浏览与账户' : 'Browse and account'}</h2>
              <nav aria-labelledby="footer-discover">
                <Link href="/#explore">{admin ? '浏览知识库' : 'Browse knowledge bases'}</Link>
                <Link href="/account">{admin ? '读者账户' : 'Reader account'}</Link>
                <Link href="/orders/lookup">{admin ? '查询订单' : 'Find orders'}</Link>
                <Link href="/creator-onboarding">{admin ? '创作者申请' : 'Creator application'}</Link>
              </nav>
            </div>
            <div>
              <h2 id="footer-legal">{admin ? '法律与帮助' : 'Legal and help'}</h2>
              <nav aria-labelledby="footer-legal">
                {links.map(({ id, label }) => (
                  <Link key={id} href={`/legal/${id}`}>{admin ? adminLabels[id] : label}</Link>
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
