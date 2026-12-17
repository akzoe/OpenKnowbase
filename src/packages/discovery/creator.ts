import { cardsFor, creatorId } from '@/packages/discovery/search'
import { getCreatorByUsername, listBases } from '@/packages/reading/catalog'

export async function publicCreator(username: string) {
  try {
    const author = username.length <= 100 ? await getCreatorByUsername(username) : null
    if (!author) return { status: 404, error: 'Creator not found' } as const
    const cards = await creatorCards(author.id)
    const user = {
      id: String(author.id), username: author.username, displayName: author.displayName,
      bio: author.bio, avatar: null, isCreator: true, kbCount: cards.length, creator_profile: null,
    }
    const knowledgeBases = cards.map(({ id, title, description, category, coverImage, noteCount }) => ({
      id, title, description, category, coverImage, noteCount,
    }))
    return { status: 200, data: { user, knowledgeBases } } as const
  } catch {
    return { status: 500, error: 'Couldn’t load the creator page' } as const
  }
}

export async function creatorCards(id: number) {
  return cardsFor((await listBases()).filter(base => creatorId(base) === id))
}
