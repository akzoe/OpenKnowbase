import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">OpenKnowbase　/　404</p>
      <h1>找不到页面</h1>
      <p className="muted">页面不存在或已被移除。</p>
      <div className="row">
        <Link className="btn" href="/">返回首页</Link>
        <Link className="btn secondary" href="/account/library">我的知识库</Link>
      </div>
    </main>
  )
}
