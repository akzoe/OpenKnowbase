import { discover, loadError, optionsFor } from '@/app/(frontend)/_discovery/catalog'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' }
  const params = new URL(request.url).searchParams
  try {
    const query = Object.fromEntries(['q', 'category', 'sort', 'page'].map((key) => [key, params.get(key) ?? '']))
    const { categories, knowledgeBases, hasMore } = await discover(optionsFor(query))
    return Response.json({ categories, knowledgeBases, hasMore }, { headers })
  } catch {
    return Response.json({ error: loadError }, { headers, status: 500 })
  }
}
