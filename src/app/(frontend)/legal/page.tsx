import { LegalDocument } from './document'
import { HashRedirect } from './hash-redirect'
import { legalSections } from '@/packages/legal/documents'

export const metadata = { title: 'Terms of Service and Privacy Policy', robots: { index: false } }

// The server never receives URL fragments. Keep the terms readable without JavaScript.
export default function LegalIndex() {
  return (
    <>
      <HashRedirect sections={legalSections.map(({ id }) => id)} />
      <LegalDocument section={legalSections[0]} />
    </>
  )
}
