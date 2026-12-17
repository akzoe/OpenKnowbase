import { revalidatePath } from 'next/cache'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireUser } from '@/packages/identity/session'
import { parseSupportTarget, readerSupport, submitSupport } from '@/packages/operations/support'
import { SubmitOrder } from '../payment/SubmitOrder'
import { noteReasons, orderReasons, supportStatuses, TicketDetails, ticketTitle } from './details'
import styles from './support.module.css'

export const metadata = { title: 'Support and reports', robots: { index: false } }

async function submit(form: FormData) {
  'use server'
  await requireUser('/support')
  const target = parseSupportTarget({ order: form.get('order'), note: form.get('note') })
  const result = await submitSupport(form).catch(() => 'failed')
  const query = new URLSearchParams({ result })
  if (result === 'invalid' && target) {
    for (const [key, value] of Object.entries(target)) query.set(key, value)
  }
  revalidatePath('/support')
  revalidatePath('/admin/support')
  redirect(`/support?${query}`)
}

export default async function SupportPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = await searchParams
  const page = typeof query.page === 'string' && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1
  const { item, history } = await readerSupport(parseSupportTarget(query), page)
  const unavailable = query.result === 'unavailable' || (!item && (query.order != null || query.note != null))
  const invalid = query.result === 'invalid'
  const showOrderLink = !item && !history.docs.length && page === 1
  return (
    <main className={cn('wrap page stack', styles.shell)}>
      <header>
        <h1>Support and reports</h1>
        {!showOrderLink && <Link className="btn secondary" href="/account/orders">My orders</Link>}
      </header>
      <p>Request help or appeal from My orders, or report a note from its page. Staff review each request. Check progress and replies here. Requests don’t automatically issue refunds.</p>
      {unavailable && <p role="alert" className="error">Couldn’t submit. Start again from your own order or a note you can view.</p>}
      {query.result === 'submitted' && <p role="status" className="notice">Submitted. Track progress below.</p>}
      {query.result === 'unchanged' && <p role="alert" className="error">A similar request may be open, or the content may have changed. Check your records below.</p>}
      {query.result === 'failed' && <p role="alert" className="error">Couldn’t confirm submission. Check your records below before retrying.</p>}
      {item && (
        <form className="panel stack" action={submit} aria-labelledby="target">
          <h2 id="target">{item.kind === 'order' ? 'Support and appeals' : 'Report note'} · {item.title}</h2>
          {item.kind === 'order' ? (
            <>
              <input type="hidden" name="order" value={item.reference} />
              <p className="muted">Order number <code>{item.reference}</code></p>
              <fieldset>
                <legend>Request type (required)</legend>
                {Object.entries(orderReasons).map(([value, label]) => (
                  <label className={styles.choice} htmlFor={value} key={value}>
                    <input id={value} type="radio" name="reason" value={value} required defaultChecked={value === 'SERVICE'} />
                    {label}
                  </label>
                ))}
              </fieldset>
            </>
          ) : (
            <>
              <input type="hidden" name="note" value={item.id} />
              <label className="field" htmlFor="reason">Report reason (required)
                <select id="reason" name="reason" defaultValue="" required>
                  <option value="" disabled>Select a reason</option>
                  {Object.entries(noteReasons).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </label>
            </>
          )}
          <div className="field">
            <label htmlFor="description">Description (required)</label>
            <p className="muted" id="help">In up to 500 characters, describe the issue and desired outcome. Leave out passwords, codes, card numbers and other people’s private information.</p>
            <textarea id="description" name="description" rows={4} maxLength={500} required
              aria-invalid={invalid || undefined} aria-describedby={invalid ? 'help invalid' : 'help'} />
            {invalid && <p role="alert" className="error" id="invalid">Choose a type or reason and enter a description of 1–500 characters.</p>}
          </div>
          <div className="row">
            <SubmitOrder primary label={item.kind === 'order' ? 'Submit request' : 'Submit report'} />
            <Link className="btn secondary" href="/support">Cancel</Link>
          </div>
        </form>
      )}
      <header>
        <h2>My requests</h2>
        <span className="muted">{history.totalDocs} {history.totalDocs === 1 ? 'request' : 'requests'} · Beijing time</span>
      </header>
      {!history.docs.length && (
        <div className={cn('panel', styles.empty)}>
          <p className="muted">No records on this page.</p>
          {page > 1 ? (
            <Link className="btn secondary" href="/support">Back to first page</Link>
          ) : showOrderLink && (
            <Link className="btn secondary" href="/account/orders">My orders</Link>
          )}
        </div>
      )}
      {history.docs.map((ticket) => (
        <article className="panel stack" key={ticket.id}>
          <header>
            <h3>{ticketTitle(ticket)}</h3>
            <strong className={styles.status}>{supportStatuses[ticket.status]}</strong>
          </header>
          <TicketDetails ticket={ticket} />
        </article>
      ))}
      {(history.totalPages > 1 || page > 1) && (
        <nav className="row" aria-label="Request pagination">
          {page > 1 && <Link className="btn secondary" href={`/support?page=${Math.min(history.totalPages, page - 1)}`}>Previous</Link>}
          <span>Page {page} of {history.totalPages}</span>
          {page < history.totalPages && <Link className="btn secondary" href={`/support?page=${page + 1}`}>Next</Link>}
        </nav>
      )}
    </main>
  )
}
