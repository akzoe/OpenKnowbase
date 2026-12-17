'use client'

export default function AccountError({ retry }: { retry: () => void }) {
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">我的账户</p>
      <h1>暂时无法加载账户</h1>
      <p className="muted" role="alert">请检查网络连接后重试。</p>
      <div className="row">
        <button type="button" className="btn" onClick={() => retry()}>重新加载</button>
      </div>
    </main>
  )
}
