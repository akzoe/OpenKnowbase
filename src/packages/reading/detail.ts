import { viewer } from '@/packages/identity/session'
import { safeReturnTo } from '@/packages/identity/addresses'
import { termsFor, type Query } from '@/packages/discovery/search'
import { getBase, getCreator, listNotes, relationId } from './catalog'
import { readerGrant } from './lib/grants'

export async function knowledgeBaseDetail(id: number, query: Query = {}) {
  const base = await getBase(id)
  if (!base) return null
  const user = await viewer()
  const creator = relationId(base.creator)
  const [notes, author, grant] = await Promise.all([listNotes(id), getCreator(creator), readerGrant(user, id)])
  const owner = user?.role === 'creator' && user.id === creator
  const self = `/kb-profile/${base.id}`
  const returnTo = safeReturnTo(query.returnTo, self)
  const requested = notes.find((note) => returnTo.split(/[?#]/, 1)[0] === `/kb-note/${note.id}`)
  const memberNote = notes.find((note) => note.audience === 'members')
  const firstNote = requested ?? memberNote ?? notes[0]
  const destination = requested?.audience === 'members' ? returnTo : memberNote ? `/kb-note/${memberNote.id}` : self
  return { base, notes, author, owner, subscribed: !!grant, signedIn: !!user, hasAccess: owner || !!grant,
    terms: termsFor(base), self, requested, firstNote, destination }
}
