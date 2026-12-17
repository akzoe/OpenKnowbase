'use client'

export default function AccountError({ retry }: { retry: () => void }) {
  return (
    <main className="wrap page site-status">
      <p className="eyebrow">My account</p>
      <h1>Couldn’t load your account</h1>
      <p className="muted" role="alert">Check your connection and try again.</p>
      <div className="row">
        <button type="button" className="btn" onClick={() => retry()}>Reload</button>
      </div>
    </main>
  )
}
