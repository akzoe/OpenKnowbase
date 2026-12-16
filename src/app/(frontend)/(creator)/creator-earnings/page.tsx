import Link from 'next/link'
import { sandboxEnabled } from '@/lib/commerce'
import { myStatement, percent } from '@/lib/earnings'
import { cursor, Statement } from '../../Statement'
import type { Query } from '../../payment/flow'

export const metadata = { title: '我的收益' }

export default async function Earnings({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const sandbox = sandboxEnabled()
  const statement = await myStatement(sandbox, cursor(query.before))
  return <>
    <Link href="/creator-dashboard">返回创作工作台</Link>
    <h1>我的收益</h1>
    <p>{statement.terms ? `新订单分成比例 ${percent(statement.terms.bps)}` : sandbox
      ? '模拟订单按 80% 演示。' : '尚未登记分成约定，暂不能收款。请联系运营人员。'}</p>
    <Statement statement={statement} sandbox={sandbox} href="/creator-earnings?view=recent" />
  </>
}
