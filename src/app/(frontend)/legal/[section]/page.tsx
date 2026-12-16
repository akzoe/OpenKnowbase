import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { siteOrigin } from '@/lib/site-origin'
import { LegalDocument } from '../document'
import { legalSections } from '../sections'

type Props = { params: Promise<{ section: string }> }

async function currentDocument({ params }: Props) {
  const { section } = await params
  return legalSections.find(({ id }) => id === section) ?? notFound()
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { label, text, id } = await currentDocument(props)
  const origin = siteOrigin()
  return {
    title: `${label}（上线前草案）`,
    description: `尚未生效。${text}`,
    alternates: origin ? { canonical: `${origin}/legal/${id}` } : undefined,
  }
}

export default async function LegalPage(props: Props) {
  return <LegalDocument section={await currentDocument(props)} />
}
