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
      --line: #D1CDC7;
      --control: #79756D;
      --accent: #EEF773;
      --accent-strong: #CBD810;
      --sand: #F6F0E3;
      --blue-ink: #285483;
      --pill: 9999px;
      --radius-control: 12px;
      --radius-lg: 24px;
      --sans: 'DM Sans', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, -apple-system, 'Segoe UI', sans-serif;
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
      overflow-wrap: anywhere;
    }
    a { color: inherit; text-decoration: none; }
    img { display: block; }
    :focus-visible { outline: 2px solid var(--blue-ink); outline-offset: 3px; }
    .shell { inline-size: min(1280px, 100% - 2 * clamp(1rem, 4vw, 4rem)); margin-inline: auto; }
    .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; min-block-size: 4rem; }
    .brand { display: inline-flex; align-items: center; gap: 0.5rem; color: var(--ink); font-size: 1.3125rem; font-weight: 700; }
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
      background: var(--sand);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
    }
    h1 {
      margin: 0;
      max-inline-size: 11em;
      color: var(--ink);
      font-size: clamp(2rem, 1.375rem + 2.75vw, 3rem);
      font-weight: 600;
      line-height: 1.2;
      text-wrap: balance;
    }
    .lede { text-wrap: pretty; margin: 0; max-inline-size: 30em; color: var(--muted); font-size: clamp(1rem, 0.95rem + 0.35vw, 1.1875rem); line-height: 1.8; }
    .actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 0.75rem; margin-block-start: clamp(0.25rem, 1.5vw, 0.75rem); }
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
    .foot { padding-block: clamp(1.5rem, 3vw, 2.25rem); color: var(--muted); font-size: 0.875rem; }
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
      <h1 id="retired-title">此页面已停用</h1>
      <p class="lede">这个旧链接已失效。你可以在知识库目录中查找其他内容。</p>
      <nav class="actions" aria-label="继续浏览">
        <a class="btn primary" href="/#explore">浏览知识库</a>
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
