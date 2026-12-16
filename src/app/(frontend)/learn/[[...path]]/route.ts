// A Route Handler preserves the 410 status even when the rest of the app streams.
export function GET() {
  return new Response(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>页面已停用 · OpenKnowbase</title>
  <style>
    :root {
      color-scheme: light;
      --paper: #FEFDFB;
      --surface: #FFFFFF;
      --ink: #1B1A18;
      --muted: #55534E;
      --tertiary: #79756D;
      --line: #D1CDC7;
      --control: #79756D;
      --accent: #EEF773;
      --accent-strong: #CBD810;
      --sand: #F6F0E3;
      --blue-ink: #285483;
      --pill: 9999px;
      --radius-control: 14px;
      --radius-lg: 24px;
      --sans: 'DM Sans', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, -apple-system, 'Segoe UI', sans-serif;
      --ease-out: cubic-bezier(0.075, 0.82, 0.165, 1);
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-block-size: 100dvh;
      display: flex;
      flex-direction: column;
      background: var(--paper);
      color: var(--ink);
      font: 400 1rem/1.6 var(--sans);
      -webkit-font-smoothing: antialiased;
    }
    a { color: inherit; text-decoration: none; }
    img { display: block; }
    :focus-visible { outline: 2px solid var(--blue-ink); outline-offset: 3px; }
    .shell { inline-size: min(1120px, 100% - 2 * clamp(1rem, 5vw, 3rem)); margin-inline: auto; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-block-size: 76px; }
    .brand { display: inline-flex; align-items: center; gap: 0.5rem; color: var(--ink); font-size: 1.3125rem; font-weight: 700; letter-spacing: -0.04em; }
    .brand:hover { text-decoration: underline; text-underline-offset: 0.2em; }
    .brand img { inline-size: 32px; block-size: 32px; }
    .code {
      display: inline-flex;
      align-items: center;
      min-block-size: 1.875rem;
      padding: 0.25rem 0.75rem;
      border: 1px solid var(--line);
      border-radius: var(--pill);
      background: var(--surface);
      color: var(--muted);
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1.3;
      letter-spacing: 0.05em;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    main { flex: 1; display: grid; align-content: center; padding-block: clamp(1.5rem, 4vw, 3rem) clamp(2.5rem, 6vw, 5rem); }
    .panel {
      display: grid;
      justify-items: start;
      gap: clamp(1rem, 2.4vw, 1.5rem);
      padding: clamp(1.5rem, 6vw, 4.5rem);
      background: var(--sand);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
    }
    h1 {
      margin: 0;
      max-inline-size: 11em;
      color: var(--ink);
      font-size: clamp(2.125rem, 1.25rem + 5vw, 4.25rem);
      font-weight: 600;
      line-height: 1.1;
      letter-spacing: -0.045em;
      text-wrap: balance;
    }
    .lede { margin: 0; max-inline-size: 30em; color: var(--muted); font-size: clamp(1rem, 0.95rem + 0.35vw, 1.1875rem); line-height: 1.8; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-block-start: clamp(0.25rem, 1.5vw, 0.75rem); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-block-size: 2.875rem;
      padding: 0.625rem 1.25rem;
      border: 1px solid transparent;
      border-radius: var(--radius-control);
      font-size: 0.9375rem;
      font-weight: 600;
      line-height: 1.4;
      text-align: center;
      text-decoration: none;
    }
    .btn.primary { background: var(--accent); color: var(--ink); }
    .btn.primary:hover { background: var(--accent-strong); }
    .btn.secondary { background: transparent; color: var(--ink); border-color: var(--control); }
    .btn.secondary:hover { background: var(--surface); border-color: var(--ink); }
    .foot { padding-block: clamp(1.5rem, 3vw, 2.25rem); color: var(--tertiary); font-size: 0.8125rem; letter-spacing: 0.01em; }
    .foot p { margin: 0; }
    @media (prefers-reduced-motion: no-preference) {
      .btn { transition: background-color 0.3s var(--ease-out), border-color 0.2s var(--ease-out); }
    }
    @media (max-width: 44rem) {
      .top { min-block-size: 68px; }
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
      <h1 id="retired-title">此页面已停用</h1>
      <p class="lede">这里的旧内容不再提供。</p>
      <nav class="actions" aria-label="继续浏览">
        <a class="btn primary" href="/">返回首页</a>
        <a class="btn secondary" href="/#explore">浏览知识库</a>
        <a class="btn secondary" href="/account">我的账户</a>
      </nav>
    </section>
  </main>
  <footer class="shell foot">
    <p>OpenKnowbase · 每个人的随身知识库</p>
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
