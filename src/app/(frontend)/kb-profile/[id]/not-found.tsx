import Link from 'next/link'

export default function BaseUnavailable() {
  return (
    <main className="wrap page stack">
      <h1>内容暂时不可用</h1>
      <p>这个知识库暂时无法阅读。你可以稍后再试，或查看其他知识库。</p>
      <div><Link href="/#explore" className="btn">发现知识库</Link></div>
    </main>
  )
}
