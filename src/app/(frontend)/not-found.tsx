import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">OpenKnowbase · 404</p>
      <h1>Page not found</h1>
      <p className="muted">This page doesn’t exist or has been removed.</p>
      <div className="row">
        <Link className="btn primary" href="/">Back to home</Link>
      </div>
    </main>
  )
}
