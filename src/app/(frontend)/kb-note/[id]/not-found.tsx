import Link from 'next/link'

export default function MissingNote() {
  return (
    <main className="wrap page stack">
      <h1>找不到笔记</h1>
      <p>此笔记可能已被撤回、未发布，或暂时无法阅读。</p>
      <div className="row"><Link className="btn" href="/">返回首页</Link></div>
    </main>
  )
}
