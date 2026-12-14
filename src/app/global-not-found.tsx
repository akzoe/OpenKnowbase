import NotFound from './(frontend)/not-found'
import './(frontend)/styles.css'

export const metadata = { title: '找不到页面 · OpenKnowbase' }

export default function GlobalNotFound() {
  return (
    <html lang="zh-CN" className="okb">
      <body><NotFound /></body>
    </html>
  )
}
