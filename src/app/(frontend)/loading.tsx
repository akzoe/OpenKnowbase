export default function Loading() {
  return (
    <main className="wrap page site-status" aria-busy="true">
      <label htmlFor="loading-page" className="muted">正在加载…</label>
      <progress id="loading-page" />
    </main>
  )
}
