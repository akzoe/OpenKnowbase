import app from '../.open-next/worker.js'

export * from '../.open-next/worker.js'

const stagingWorker = {
  async fetch(request, env, ctx) {
    if (env.OKB_ENV !== 'staging' || new URL(request.url).origin !== env.OKB_SITE_URL) {
      return new Response(null, { status: 403 })
    }
    const result = await app.fetch(request, env, ctx)
    const response = new Response(result.body, result)
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  },
}

export default stagingWorker
