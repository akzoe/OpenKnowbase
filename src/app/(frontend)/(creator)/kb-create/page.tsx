import { requireRole } from '@/packages/identity/session'
import { cn } from '@/lib/cn'
import { CreatorForm } from '../CreatorForm'
import { Back, ProductInputs } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: 'Create a knowledge base' }

export default async function CreateKnowledgeBase() {
  await requireRole('creator', '/kb-create')
  return <div className={cn('stack', styles.focus)}>
    <Back />
    <header className={styles.heading}>
      <h1>Create a knowledge base</h1>
      <p className="muted">Only you can see it at first. Write notes and set prices before submitting the listing for review.</p>
    </header>
    <section className="panel stack">
      <h2>Knowledge base details</h2>
      <CreatorForm command={{ type: 'create' }} label="Create a knowledge base" primary="Create a knowledge base">
        <ProductInputs />
      </CreatorForm>
    </section>
  </div>
}
