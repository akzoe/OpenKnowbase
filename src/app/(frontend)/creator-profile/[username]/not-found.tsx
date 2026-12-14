import Link from 'next/link'

export default function AuthorUnavailable() {
  return (
    <main className="wrap page stack">
      <h1>找不到创作者</h1>
      <p>你可以浏览其他创作者的知识库。</p>
      <div><Link href="/#explore" className="btn">发现知识库</Link></div>
    </main>
  )
}
