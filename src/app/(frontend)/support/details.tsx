import { noteReasons as adminNotes, orderReasons as adminOrders, supportStatuses as adminStatuses, type SupportTicket } from '@/packages/operations/support'
import { beijingTime } from '../account/format'
import styles from './support.module.css'

export const orderReasons: typeof adminOrders = { SERVICE: 'Order support', APPEAL: 'Order appeal' }
export const noteReasons: typeof adminNotes = {
  COPYRIGHT: 'Copyright infringement', SPAM: 'Spam', HARASSMENT: 'Harassment', HATE_SPEECH: 'Hate speech',
  VIOLENCE: 'Violence', NUDITY: 'Nudity', OTHER: 'Other issue',
}
export const supportStatuses: typeof adminStatuses = {
  PENDING: 'Pending', REVIEWED: 'In progress', RESOLVED: 'Resolved', DISMISSED: 'Dismissed',
}

export function ticketTitle(ticket: SupportTicket, admin = false) {
  const orders = admin ? adminOrders : orderReasons
  const notes = admin ? adminNotes : noteReasons
  const reasons: Record<string, string> = ticket.kind === 'order' ? orders : notes
  const label = Object.hasOwn(reasons, ticket.reason) ? reasons[ticket.reason] : notes.OTHER
  return ticket.kind === 'order' ? `${label} · ${ticket.reference}` : `${admin ? '笔记' : 'Note'} #${ticket.reference} · ${label}`
}

export function TicketDetails({ ticket, admin = false }: { ticket: SupportTicket; admin?: boolean }) {
  const statuses = admin ? adminStatuses : supportStatuses
  return (
    <div className={styles.details}>
      <p className="muted">
        <time dateTime={ticket.createdAt}>{beijingTime(ticket.createdAt, admin)}</time> {admin ? '提交 · 工单号' : '· Ticket'} <code>{ticket.id}</code>
      </p>
      <p>{ticket.description}</p>
      {ticket.replies.map((reply, index) => (
        <div className={styles.reply} key={index}>
          <p><strong>{admin ? '运营回复' : 'Staff reply'} · {statuses[reply.status]}</strong> <time dateTime={reply.at}>{beijingTime(reply.at, admin)}</time></p>
          <p>{reply.text}</p>
        </div>
      ))}
    </div>
  )
}
