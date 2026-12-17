'use client'

import Link from 'next/link'
import { useAdminRoute } from './useAdminRoute'

export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  const admin = useAdminRoute()
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">OpenKnowbase</p>
      <h1>{admin ? '页面出现问题' : 'Something went wrong'}</h1>
      <p className="muted" role="alert">{admin ? '暂时无法显示页面内容。请稍后重试。' : 'We couldn’t show this page. Try again later.'}</p>
      <div className="row">
        <button className="btn" type="button" onClick={() => retry()}>{admin ? '重试' : 'Try again'}</button>
        <Link className="btn secondary" href="/">{admin ? '返回首页' : 'Back to home'}</Link>
      </div>
    </main>
  )
}
