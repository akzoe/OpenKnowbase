import { discover, loadError, optionsFor } from '@/packages/discovery/search'

export async function discoveryData(request: Request) {
  const params = new URL(request.url).searchParams
  const query = Object.fromEntries(['q', 'category', 'sort', 'page'].map((key) => [key, params.get(key) ?? '']))
  const { categories, knowledgeBases, hasMore } = await discover(optionsFor(query))
  return { categories, knowledgeBases, hasMore }
}

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' }
  try {
    return Response.json(await discoveryData(request), { headers })
  } catch {
    return Response.json({ error: loadError }, { headers, status: 500 })
  }
}
