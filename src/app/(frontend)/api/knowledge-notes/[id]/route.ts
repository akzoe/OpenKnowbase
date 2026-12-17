import { parseNoteId, readNote } from '@/packages/reading/note'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = parseNoteId((await params).id)
  try {
    const note = id ? await readNote(id) : null
    if (!note) return Response.json({ error: 'Note not found' }, { status: 404, headers })
    return Response.json({ note }, { headers })
  } catch {
    return Response.json({ error: 'Couldn’t load the note' }, { status: 500, headers })
  }
}
