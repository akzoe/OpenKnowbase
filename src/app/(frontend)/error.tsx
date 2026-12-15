'use client'

import Link from 'next/link'

export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">OpenKnowbase</p>
      <h1>页面出现问题</h1>
      <p className="muted" role="alert">加载页面时出错。你可以重试，或返回首页继续浏览。</p>
      <div className="row">
        <button className="btn" type="button" onClick={() => retry()}>重试</button>
        <Link className="btn secondary" href="/">返回首页</Link>
      </div>
    </main>
  )
}
