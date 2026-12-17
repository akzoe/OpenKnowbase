import { requireRole } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { CreatorForm } from '../CreatorForm'
import { Back, ProductInputs } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: '创建知识库' }

export default async function CreateKnowledgeBase() {
  await requireRole('creator', '/kb-create')
  return <div className={cn('stack', styles.focus)}>
    <Back />
    <header className={styles.heading}>
      <h1>创建知识库</h1>
      <p className="muted">创建后仅自己可见。你可以先写笔记、设置价格，再提交商品审核。</p>
    </header>
    <section className="panel stack">
      <h2>知识库基本信息</h2>
      <CreatorForm command={{ type: 'create' }} label="创建知识库" primary="创建知识库">
        <ProductInputs />
      </CreatorForm>
    </section>
  </div>
}
