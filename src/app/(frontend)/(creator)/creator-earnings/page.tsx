import { sandboxEnabled } from '@/packages/payments/mode'
import { myStatement, percent } from '@/packages/earnings/statement'
import { cursor, Statement } from '../../Statement'
import type { Query } from '../../payment/flow'
import { Back } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: 'My earnings' }

export default async function Earnings({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const sandbox = sandboxEnabled()
  const statement = await myStatement(cursor(query.before))
  return <>
    <Back />
    <header className={styles.heading}>
      <h1>My earnings</h1>
      <p className="muted">{statement.terms ? <>Your share of new orders <strong>{percent(statement.terms.bps)}</strong></> : sandbox
        ? 'Demo orders use an 80% share.' : 'Contact the team to set up your revenue share before accepting payments.'}</p>
    </header>
    <Statement statement={statement} sandbox={sandbox} href="/creator-earnings?view=recent" />
  </>
}
