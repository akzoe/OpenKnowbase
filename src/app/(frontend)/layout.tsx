import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { viewer } from '@/packages/identity/session'
import { siteOrigin } from '@/packages/http/origin'
import { legalSections } from '@/packages/legal/documents'
import { SiteShell } from './SiteShell'
import './styles.css'

const slogan = 'Knowledge to go'
const origin = siteOrigin()

export const metadata: Metadata = {
  metadataBase: origin ? new URL(origin) : null,
  title: { default: `OpenKnowbase · ${slogan}`, template: '%s · OpenKnowbase' },
  description: `${slogan}. Explore notes by independent creators. Read public notes before you decide to subscribe.`,
  icons: { icon: '/openknowbase.svg' },
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await viewer()
  const links = legalSections.map(({ id, label }) => ({ id, label }))
  return <SiteShell role={user?.role} slogan={slogan} links={links}>{children}</SiteShell>
}
