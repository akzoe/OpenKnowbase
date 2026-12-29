import 'server-only'
import { base64url, createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose'
import { normalizeEmail } from '@/packages/identity/addresses'
import { siteOrigin } from '@/packages/http/origin'

const endpoints = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    keys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  },
  apple: {
    authorize: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token',
    issuer: 'https://appleid.apple.com',
    keys: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
  },
}

export type Provider = keyof typeof endpoints

export function socialConfig(provider: Provider) {
  const origin = siteOrigin()
  if (!origin?.startsWith('https://')) return null
  const redirect = `${origin}/api/auth/social/${provider}/callback`
  if (provider === 'google') {
    const client = process.env.OKB_GOOGLE_CLIENT_ID?.trim()
    const secret = process.env.OKB_GOOGLE_CLIENT_SECRET?.trim()
    return client && secret ? { provider, origin, redirect, client, secret } : null
  }
  const client = process.env.OKB_APPLE_CLIENT_ID?.trim()
  const team = process.env.OKB_APPLE_TEAM_ID?.trim()
  const kid = process.env.OKB_APPLE_KEY_ID?.trim()
  const key = process.env.OKB_APPLE_PRIVATE_KEY?.trim().replaceAll('\\n', '\n')
  return client && team && kid && key?.startsWith('-----BEGIN PRIVATE KEY-----')
    ? { provider, origin, redirect, client, team, kid, key } : null
}

type Config = NonNullable<ReturnType<typeof socialConfig>>

export function randomToken() {
  return base64url.encode(crypto.getRandomValues(new Uint8Array(32)))
}

export async function digest(value: string) {
  return base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
}

export async function authorizationURL(config: Config, state: string, nonce: string, verifier: string) {
  const url = new URL(endpoints[config.provider].authorize)
  url.search = new URLSearchParams({
    client_id: config.client, redirect_uri: config.redirect, response_type: 'code', response_mode: 'form_post', nonce, state,
    ...(config.provider === 'google'
      ? { scope: 'openid email', code_challenge: await digest(verifier), code_challenge_method: 'S256', prompt: 'select_account' }
      : { scope: 'email' }),
  }).toString()
  return url
}

async function clientSecret(config: Config) {
  if (config.provider === 'google') return config.secret
  const key = await importPKCS8(config.key, 'ES256')
  return new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: config.kid })
    .setIssuer(config.team).setSubject(config.client).setAudience(endpoints.apple.issuer)
    .setIssuedAt().setExpirationTime('5m').sign(key)
}

export async function exchangeCode(config: Config, code: string, nonce: string, verifier: string) {
  const { provider, client } = config
  const { token, issuer, keys } = endpoints[provider]
  const response = await fetch(token, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: config.redirect,
      client_id: client, client_secret: await clientSecret(config),
      ...(provider === 'google' ? { code_verifier: verifier } : {}),
    }),
  })
  if (!response.ok) throw new Error('Authorization code verification failed')
  const tokens: unknown = await response.json()
  if (!tokens || typeof tokens !== 'object' || !('id_token' in tokens) || typeof tokens.id_token !== 'string') {
    throw new Error('Missing identity token')
  }
  const { payload } = await jwtVerify(tokens.id_token, keys, {
    algorithms: ['RS256'], issuer, audience: client, requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
    maxTokenAge: '10m',
  })
  if (payload.nonce !== nonce || payload.aud !== client ||
      (payload.azp !== undefined && payload.azp !== client) ||
      typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 255) {
    throw new Error('Identity token mismatch')
  }
  const email = normalizeEmail(payload.email)
  const verified = payload.email_verified === true || payload.email_verified === 'true'
  if (!email || !verified) return null
  return { email, subjectHash: await digest(`${provider}:${payload.sub}`) }
}
