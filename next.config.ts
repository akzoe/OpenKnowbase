import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'

// Retired pages with no successor share a Route Handler so they return HTTP 410.
const retiredPages = [
  '/feed', '/post', '/about', '/messages', '/creator-post', '/creator-category',
  '/account/inbox', '/account/notifications', '/account/security', '/account/subscriptions',
  '/admin/analytics', '/admin/audit-logs', '/admin/categories', '/admin/earnings',
  '/admin/invites', '/admin/reports', '/admin/settings', '/admin/threads',
  '/admin/withdrawals', '/admin/products', '/admin/subscriptions',
  '/subscription/success', '/subscription/cancel',
]

const nextConfig: NextConfig = {
  agentRules: false,
  // Build workers open the local D1 file through Wrangler; one worker avoids SQLITE_BUSY.
  experimental: { globalNotFound: true, cpus: 1 },
  async redirects() {
    return [
      ...[
        '/login.html',
        '/register',
        '/forgot-password',
        '/reset-password',
        '/forgot',
        '/reset',
        '/claim',
        '/bind-phone',
      ].map((source) => ({ source, destination: '/login', permanent: true })),
      { source: '/verify/wechat', destination: '/recover', permanent: true },
      ...['terms', 'privacy', 'cookies', 'copyright', 'contact', 'about'].map((section) => ({
        source: `/${section}`, destination: `/legal/${section}`, permanent: true,
      })),
      { source: '/search', destination: '/', permanent: true },
      { source: '/categories', destination: '/', permanent: true },
      { source: '/explore', destination: '/#explore', permanent: true },
      { source: '/user/:username', destination: '/creator-profile/:username.html', permanent: true },
      { source: '/admin/dashboard', destination: '/admin/content-review', permanent: true },
      { source: '/admin/product-reviews', destination: '/admin/content-review', permanent: true },
      { source: '/admin/payments', destination: '/admin/orders', permanent: true },
      { source: '/payment/wechat-jsapi', destination: '/payment/qr', permanent: true },
      { source: '/payment/wechat-native', destination: '/payment/qr', permanent: true },
    ]
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/kb-profile/:id\\.html', destination: '/kb-profile/:id' },
        { source: '/kb-note/:id\\.html', destination: '/kb-note/:id' },
        { source: '/creator-profile/:username\\.html', destination: '/creator-profile/:username' },
        // Keep numeric user IDs, auth endpoints and collection actions with Payload.
        {
          source: '/api/users/:username((?!(?:[0-9]+|access|count|distinct|init|login|logout|me|unlock|verify|versions)$)[A-Za-z0-9_]{2,30})',
          destination: '/api/creator-public/:username',
        },
        ...retiredPages.map((path) => ({
          source: `${path}/:rest*`,
          destination: path.startsWith('/admin/') ? '/learn/retired-admin' : '/learn/retired',
        })),
      ],
      afterFiles: [],
      fallback: [],
    }
  },
  images: {
    localPatterns: [
      {
        pathname: '/api/media/file/**',
      },
      { pathname: '/covers/**' },
      { pathname: '/openknowbase.svg' },
    ],
  },
  // Packages with Cloudflare Workers (workerd) specific code
  // Read more: https://opennext.js.org/cloudflare/howtos/workerd
  serverExternalPackages: ['jose', 'pg-cloudflare'],

  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
