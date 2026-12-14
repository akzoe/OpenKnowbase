import { LegalDocument } from './document'
import { HashRedirect } from './hash-redirect'
import { legalSections } from './sections'

export const metadata = { title: '服务条款与隐私政策', robots: { index: false } }

// The server never receives URL fragments. Keep the terms readable without JavaScript.
export default function LegalIndex() {
  return (
    <>
      <HashRedirect sections={legalSections.map(({ id }) => id)} />
      <LegalDocument section={legalSections[0]} />
    </>
  )
}
