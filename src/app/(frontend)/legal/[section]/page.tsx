import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { siteOrigin } from '@/packages/http/origin'
import { LegalDocument } from '../document'
import { legalSections } from '@/packages/legal/documents'

type Props = { params: Promise<{ section: string }> }

async function currentDocument({ params }: Props) {
  const { section } = await params
  return legalSections.find(({ id }) => id === section) ?? notFound()
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const section = await currentDocument(props)
  const { label, text, id } = section
  const guide = 'guide' in section
  const origin = siteOrigin()
  return {
    title: guide ? label : `${label} (Pre-launch draft)`,
    description: guide ? text : `Not yet in effect. ${text}`,
    alternates: origin ? { canonical: `${origin}/legal/${id}` } : undefined,
  }
}

export default async function LegalPage(props: Props) {
  return <LegalDocument section={await currentDocument(props)} />
}
