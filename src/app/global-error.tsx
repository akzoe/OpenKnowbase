'use client'

import PageError from './(frontend)/error'
import './(frontend)/styles.css'

export default function GlobalError(props: Parameters<typeof PageError>[0]) {
  return (
    <html lang="zh-CN" className="okb">
      <body>
        <title>页面出现问题 · OpenKnowbase</title>
        <PageError {...props} />
      </body>
    </html>
  )
}
