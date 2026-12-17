import NotFound from './(frontend)/not-found'
import './(frontend)/styles.css'

export const metadata = { title: 'Page not found · OpenKnowbase' }

export default function GlobalNotFound() {
  return (
    <html lang="en" className="okb">
      <body><NotFound /></body>
    </html>
  )
}
