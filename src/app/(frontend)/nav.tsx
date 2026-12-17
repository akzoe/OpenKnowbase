'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import { useHydrated } from './useHydrated'

import { logout } from '@/lib/auth-actions'
import { cn } from '@/lib/cn'
import type { User } from '@/payload-types'

function AccountActions({ path }: { path: string }) {
  const panel = useRef<HTMLDivElement>(null)
  const fallback = useRef<HTMLDetailsElement>(null)
  const supportsPopover = useHydrated() && 'popover' in HTMLElement.prototype

  function close() {
    if (panel.current?.matches(':popover-open')) panel.current.hidePopover()
    if (fallback.current) fallback.current.open = false
  }

  const label = (
    <>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65">
        <circle cx="12" cy="7.5" r="4" />
        <path d="M4 21a8 7 0 0 1 16 0" />
      </svg>
      <span>我的账户</span>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="m2 4 4 4 4-4" />
      </svg>
    </>
  )
  const actions = (
    <>
      <Link href="/account/profile" aria-current={path === '/account/profile' ? 'page' : undefined} onClick={close}>
        个人资料
      </Link>
      <Link href="/account/orders" aria-current={path === '/account/orders' ? 'page' : undefined} onClick={close}>
        我的订单
      </Link>
      <form action={logout}>
        <button type="submit">退出登录</button>
      </form>
    </>
  )
  const toggle = cn('site-account-toggle', path.startsWith('/account/') && path !== '/account/library' && 'site-account-current')

  if (!supportsPopover) {
    return (
      <details ref={fallback} className="site-account">
        <summary className={toggle} aria-label="我的账户">{label}</summary>
        <div className="site-actions">{actions}</div>
      </details>
    )
  }

  return (
    <div className="site-account">
      <button type="button" className={toggle} popoverTarget="account-actions" aria-label="我的账户">
        {label}
      </button>
      <div ref={panel} id="account-actions" className="site-actions" popover="auto">
        {actions}
      </div>
    </div>
  )
}

function SearchLink({ onHome }: { onHome: boolean }) {
  return (
    <a className="site-nav-link site-search" href={onHome ? '#search-knowledge-bases' : '/#search-knowledge-bases'}
      aria-label="打开知识库搜索">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m15.5 15.5 4.5 4.5" strokeLinecap="round" />
      </svg>
    </a>
  )
}

export function Navigation({ role }: { role?: User['role'] }) {
  const path = usePathname().replace(/\.html$/, '')
  const workspace = role === 'creator' ? '/creator-dashboard' : '/creator-onboarding'
  const links = [
    { href: '/', label: '发现', active: /^\/(kb-profile|kb-note|creator-profile)\//.test(path) },
    { href: '/account/library', label: '我的知识库' },
    role === 'admin'
      ? { href: '/admin/orders', label: '管理后台', active: path.startsWith('/admin/') }
      : {
          href: workspace,
          label: '创作者',
          active: /^\/(creator-products|creator-earnings|kb-create|kb-note-edit)(\/|$)/.test(path),
        },
  ]
  const login = /^\/(kb-note|kb-profile|creator-profile|checkout)\//.test(path)
    ? `/login?returnTo=${encodeURIComponent(path)}`
    : '/login'

  return (
    <nav className="site-nav" aria-label="主导航">
      {links.map(({ href, label, active }) => (
        <Link
          key={href}
          className="site-nav-link"
          href={href}
          aria-current={path === href ? 'page' : active ? 'location' : undefined}
        >
          {label}
        </Link>
      ))}
      <SearchLink onHome={path === '/'} />
      {role ? <AccountActions key={path} path={path} /> : (
        <div className="site-guest">
          <Link href="/orders/lookup" className="site-nav-link" aria-current={path === '/orders/lookup' ? 'page' : undefined}>
            查询订单
          </Link>
          <Link className="btn site-login" href={login}>登录</Link>
        </div>
      )}
    </nav>
  )
}
