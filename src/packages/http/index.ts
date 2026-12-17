import 'server-only'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import * as script from '@/packages/ingest/server'
import { CreatorError } from '@/packages/publishing/author'
import { OrderError } from '@/packages/payments/orders'
import { sameOrigin } from '@/packages/http/origin'
import { subsiteRequest } from '@/packages/subsites/http'
import { managementRoutes } from '@/packages/subsites/routes'
import { admin } from '@/packages/http/lib/admin'
import { creator } from '@/packages/http/lib/creator'
import { adapt, fail, ok, type Env } from '@/packages/http/lib/http'
import { reader } from '@/packages/http/lib/reader'
import { catalog } from '@/packages/http/lib/catalog'

export const api = new Hono<Env>().basePath('/api/v2')

api.onError((error, c) => {
  if (error instanceof z.ZodError) return fail(c, 400, 'Invalid parameters or JSON body.')
  if (error instanceof CreatorError) return fail(c, 409, error.message)
  if (error instanceof OrderError) return fail(c, 409, 'Check the current order before retrying.')
  return fail(c, 500, 'Unable to complete the request.')
})
api.notFound(c => fail(c, 404, 'Unknown API endpoint.'))

api.use('*', async (c, next) => {
  const { raw, path } = c.req
  if (!['GET', 'HEAD'].includes(raw.method)) {
    if (path !== '/api/v2/write' && !sameOrigin(raw)) return fail(c, 403, 'Invalid request origin.')
    if (raw.body && path !== '/api/v2/account/avatar' &&
        raw.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return fail(c, 415, 'Expected application/json.')
    }
  }
  await next()
})
api.use('*', bodyLimit({ maxSize: 6 * 1024 * 1024, onError: c => fail(c, 413, 'Request too large.') }))

api.route('/', catalog)
api.route('/', reader)
api.route('/creator', creator)
api.route('/admin', admin)
api.get('/write', c => adapt(c, script.GET(c.req.raw)))
api.post('/write', c => adapt(c, script.POST(c.req.raw)))

api.get('/public/subsites/:slug', c => subsiteRequest(c.req.raw, [c.req.param('slug')], 'public'))
api.post('/public/subsites/:slug/views', c => subsiteRequest(c.req.raw, [c.req.param('slug'), 'views'], 'public'))

function management(c: Context) {
  return subsiteRequest(c.req.raw, c.req.path.split('/').slice(4), 'management')
}
api.on(['GET', 'POST'], '/subsites', management)
api.get('/subsites/:site', management)
api.patch('/subsites/:site/slug', management)
for (const resource of ['pages', 'navigation', 'placements', 'versions', 'orders']) {
  api.get('/subsites/:site/' + resource + '/:id', management)
}
for (const resource of ['pages', 'navigation', 'placements', 'versions', 'orders', 'members', 'audit', 'analytics', 'validation']) {
  api.get('/subsites/:site/' + resource, management)
}
for (const key of managementRoutes) {
  const [method, path] = key.split(' ')
  api.on(method, '/subsites/:site/' + path, management)
}

api.get('/', c => ok(c, { version: 2, routes }))
// Hono records each middleware attached to a route as a separate entry.
const routes = [...new Set(api.routes.filter(r => r.method !== 'ALL').map(r => r.method + ' ' + r.path))].sort()
