// A Route Handler preserves the 410 status even when the rest of the app streams.
export function GET(request: Request) {
  const path = new URL(request.url).pathname
  const admin = path.startsWith('/admin/') || path === '/learn/retired-admin'
  return new Response(`<!doctype html>
<html lang="${admin ? 'zh-CN' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="stylesheet" href="/theme.css">
  <title>${admin ? '页面已停用' : 'Page retired'} · OpenKnowbase</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-block-size: 100dvh;
      display: flex;
      flex-direction: column;
      background: var(--background-primary);
      color: var(--foreground-primary);
      font: 400 1rem/1.6 var(--font-sans);
      overflow-wrap: anywhere;
    }
    a { color: inherit; text-decoration: none; }
    img { display: block; }
    :focus-visible { outline: 2px solid var(--brand-base); outline-offset: 2px; }
    .shell { inline-size: min(var(--grid-max-width), 100% - 2 * var(--grid-margin)); margin-inline: auto; }
    .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; min-block-size: 4rem; }
    .brand { display: inline-flex; align-items: center; gap: 0.5rem; color: var(--foreground-primary); font-size: 1.25rem; font-weight: 650; letter-spacing: -0.05em; }
    .brand:hover { text-decoration: underline; text-underline-offset: 0.2em; }
    .brand img { inline-size: 32px; block-size: 32px; }
    .code {
      display: inline-flex;
      align-items: center;
      min-block-size: 1.875rem;
      padding: 0.25rem 0.75rem;
      border: 1px solid var(--border-tertiary);
      border-radius: var(--radius-full);
      background: var(--base-default);
      color: var(--foreground-secondary);
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1.3;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    main { flex: 1; display: grid; align-content: center; padding-block: clamp(1.5rem, 4vw, 3rem) clamp(2.5rem, 6vw, 5rem); }
    .panel {
      display: grid;
      inline-size: min(100%, 48rem);
      margin-inline: auto;
      text-align: center;
      justify-items: center;
      gap: clamp(1rem, 2.4vw, 1.5rem);
      padding: clamp(1.5rem, 6vw, 4.5rem);
      background: var(--base-default);
      box-shadow: var(--shadow-drop);
      border: 1px solid var(--border-tertiary);
      border-radius: var(--card-radius);
    }
    h1 {
      margin: 0;
      max-inline-size: 11em;
      color: var(--foreground-primary);
      font: 400 clamp(2.5rem, 2rem + 1.8vw, 3.125rem)/1.12 var(--serif);
      letter-spacing: -0.04em;
      text-wrap: balance;
    }
    .lede { text-wrap: pretty; margin: 0; max-inline-size: 30em; color: var(--foreground-secondary); font-size: clamp(1rem, 0.95rem + 0.35vw, 1.1875rem); line-height: 1.8; }
    .actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 0.75rem; margin-block-start: clamp(0.25rem, 1.5vw, 0.75rem); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-block-size: 2.875rem;
      padding: 0.625rem 1.25rem;
      border: 1px solid transparent;
      border-radius: var(--control-radius);
      font-size: 0.9375rem;
      font-weight: 600;
      line-height: 1.4;
      text-align: center;
      text-decoration: none;
    }
    .btn.primary { background: var(--foreground-primary); color: var(--foreground-invert); }
    .btn.primary:hover { background: var(--foreground-secondary); }
    .btn.secondary { background: transparent; color: var(--foreground-primary); border-color: var(--border-control); }
    .btn.secondary:hover { background: var(--base-default); border-color: var(--foreground-primary); }
    .foot { padding-block: clamp(1.5rem, 3vw, 2.25rem); color: var(--foreground-secondary); font-size: 0.875rem; }
    .foot p { margin: 0; }
    @media (max-width: 24rem) {
      .brand { font-size: 1.0625rem; }
      .code { padding-inline: 0.5rem; }
    }
    @media (forced-colors: active) {
      .btn, .code { border-color: ButtonText; }
    }
  </style>
</head>
<body>
  <header class="shell top">
    <a class="brand" href="/" lang="en">
      <img src="/openknowbase.svg" alt="" width="32" height="32">
      OpenKnowbase
    </a>
    <span class="code">HTTP 410</span>
  </header>
  <main class="shell">
    <section class="panel" aria-labelledby="retired-title">
      <h1 id="retired-title">${admin ? '此页面已停用' : 'This page has been retired'}</h1>
      <p class="lede">${admin ? '这个旧链接已失效。你可以在知识库目录中查找其他内容。' : 'This link is no longer active. Browse knowledge bases to find other content.'}</p>
      <nav class="actions" aria-label="${admin ? '继续浏览' : 'Keep browsing'}">
        <a class="btn primary" href="/#explore">${admin ? '浏览知识库' : 'Browse knowledge bases'}</a>
        <a class="btn secondary" href="/account">${admin ? '我的账户' : 'My account'}</a>
      </nav>
    </section>
  </main>
  <footer class="shell foot">
    <p>OpenKnowbase · ${admin ? '每个人的随身知识库' : 'Knowledge to go'}</p>
  </footer>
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
