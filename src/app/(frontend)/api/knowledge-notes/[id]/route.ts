import { parseNoteId, readNote } from '@/lib/reading'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = parseNoteId((await params).id)
  try {
    const note = id ? await readNote(id) : null
    if (!note) return Response.json({ error: '找不到笔记' }, { status: 404, headers })
    return Response.json({ note }, { headers })
  } catch {
    return Response.json({ error: '无法加载笔记' }, { status: 500, headers })
  }
}
