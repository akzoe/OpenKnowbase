'use client'

import { useAdminRoute } from './(frontend)/useAdminRoute'
import PageError from './(frontend)/error'
import './(frontend)/styles.css'

export default function GlobalError(props: Parameters<typeof PageError>[0]) {
  const admin = useAdminRoute()
  return (
    <html lang={admin ? 'zh-CN' : 'en'} className="okb">
      <body>
        <title>{admin ? '页面出现问题' : 'Something went wrong'} · OpenKnowbase</title>
        <PageError {...props} />
      </body>
    </html>
  )
}
