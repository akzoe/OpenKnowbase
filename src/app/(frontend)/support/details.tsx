import { noteReasons, orderReasons, supportStatuses, type SupportTicket } from '@/lib/support'
import { beijingTime } from '../account/format'
import styles from './support.module.css'

export function ticketTitle(ticket: SupportTicket) {
  const reasons: Record<string, string> = ticket.kind === 'order' ? orderReasons : noteReasons
  const label = Object.hasOwn(reasons, ticket.reason) ? reasons[ticket.reason] : '其他问题'
  return ticket.kind === 'order' ? `${label} · ${ticket.reference}` : `笔记 #${ticket.reference} · ${label}`
}

export function TicketDetails({ ticket }: { ticket: SupportTicket }) {
  return (
    <div className={styles.details}>
      <p className="muted">
        <time dateTime={ticket.createdAt}>{beijingTime(ticket.createdAt)}</time> 提交 · 工单号 <code>{ticket.id}</code>
      </p>
      <p>{ticket.description}</p>
      {ticket.replies.map((reply, index) => (
        <div className={styles.reply} key={index}>
          <p><strong>运营回复 · {supportStatuses[reply.status]}</strong>　<time dateTime={reply.at}>{beijingTime(reply.at)}</time></p>
          <p>{reply.text}</p>
        </div>
      ))}
    </div>
  )
}
