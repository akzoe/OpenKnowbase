'use client'

export default function AccountError({ retry }: { retry: () => void }) {
  return (
    <main className="wrap page stack">
      <h1>账户数据加载失败</h1>
      <div className="row">
        <button type="button" className="btn" onClick={() => retry()}>重新加载</button>
      </div>
    </main>
  )
}
