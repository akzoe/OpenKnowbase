// A Route Handler preserves the 410 status even when the rest of the app streams.
export function GET() {
  return new Response(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>页面已停用 · OpenKnowbase</title>
  <style>
    body { margin: 0; background: #f8f7f2; color: #202e2b; font: 1rem/1.7 system-ui, sans-serif; }
    main { padding: 12dvh 1rem; text-align: center; }
    h1 { font-family: 'Songti SC', SimSun, serif; }
    a { display: inline-block; padding: 0.75rem; color: #146556; text-underline-offset: 0.25em; }
  </style>
</head>
<body>
  <main>
    <img src="/openknowbase.svg" alt="OpenKnowbase" width="48" height="48">
    <h1>此页面已停用</h1>
    <p>这里的旧内容不再提供。</p>
    <nav aria-label="继续浏览"><a href="/">返回首页</a><a href="/#explore">浏览知识库</a><a href="/account">我的账户</a></nav>
  </main>
</body>
</html>`, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
