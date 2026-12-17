import { cardsFor, creatorId } from '@/app/(frontend)/_discovery/catalog'
import { getCreatorByUsername, listBases } from '@/lib/catalog'

export async function GET(_request: Request, { params }: { params: Promise<{ username: string }> }) {
  const headers = { 'Cache-Control': 'private, no-store' }
  const { username } = await params
  try {
    const author = username.length <= 100 ? await getCreatorByUsername(username) : null
    if (!author) return Response.json({ error: 'Creator not found' }, { status: 404, headers })
    const bases = (await listBases()).filter((base) => creatorId(base) === author.id)
    const cards = await cardsFor(bases)
    const user = {
      id: String(author.id), username: author.username, displayName: author.displayName,
      bio: author.bio, avatar: null, isCreator: true, kbCount: cards.length, creator_profile: null,
    }
    const knowledgeBases = cards.map(({ id, title, description, category, coverImage, noteCount }) => ({
      id, title, description, category, coverImage, noteCount,
    }))
    return Response.json({ user, knowledgeBases }, { headers })
  } catch {
    return Response.json({ error: 'Couldn’t load the creator page' }, { status: 500, headers })
  }
}
