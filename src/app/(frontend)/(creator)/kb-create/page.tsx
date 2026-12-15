import { requireRole } from '@/lib/auth'
import { CreatorForm } from '../CreatorForm'
import { Back, ProductInputs } from '../ui'
import styles from '../creator.module.css'

export const metadata = { title: '创建知识库' }

export default async function CreateKnowledgeBase() {
  await requireRole('creator', '/kb-create')
  return <div className={`stack ${styles.focus}`}>
    <Back />
    <h1>创建知识库</h1>
    <p className="muted">先保存一份仅自己可见的商品草稿。你可以随时完善笔记和定价，再提交审核。</p>
    <section className="panel stack">
      <h2>知识库基本信息</h2>
      <CreatorForm command={{ type: 'create' }} label="创建知识库" primary="创建知识库">
        <ProductInputs />
      </CreatorForm>
    </section>
  </div>
}
