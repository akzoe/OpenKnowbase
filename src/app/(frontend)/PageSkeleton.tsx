export function PageSkeleton({ label }: { label: string }) {
  return (
    <main className="wrap page site-loading">
      <p className="muted" role="status">{label}</p>
      <div className="loading-shape" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </main>
  )
}
