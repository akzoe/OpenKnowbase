import Image from 'next/image'
import Link from 'next/link'

export function Icon() {
  return <Image src="/openknowbase.svg" width={22} height={22} alt="OpenKnowbase" unoptimized />
}

export function Logo() {
  return (
    <Link href="/" className="okb-logo">
      <Image src="/openknowbase.svg" width={44} height={44} alt="" unoptimized />
      OpenKnowbase
    </Link>
  )
}

export function DashboardHeader() {
  return (
    <header className="okb-dashboard">
      <div>
        <span lang="en">OpenKnowbase</span>
        <h1>管理后台</h1>
      </div>
      <nav aria-label="运营入口">
        <Link href="/admin/orders">订单管理</Link>
        <Link href="/admin/content-review">内容审核</Link>
        <Link href="/">返回前台</Link>
      </nav>
    </header>
  )
}
