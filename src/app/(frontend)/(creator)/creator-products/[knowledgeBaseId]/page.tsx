import Link from 'next/link'
import { cms } from '@/lib/cms'
import { cn } from '@/lib/cn'
import { ownedBase, productDraft, relationID } from '@/lib/creator'
import { CreatorForm } from '../../CreatorForm'
import { Back, missing, pageID, ProductInputs, SaleState, terms } from '../../ui'
import styles from '../../creator.module.css'

export const metadata = { title: '管理知识库' }

const messages = new Map([
  ['created', '知识库已创建。你可以先写笔记，也可以直接提交商品审核。'],
  ['saved', '商品草稿已保存。'], ['submitted', '商品版本已提交审核。'],
  ['active', '已开始销售。'], ['stopped', '已停止销售。'],
  ['published', '笔记已发布。'], ['withdrawn', '笔记已撤回。'],
])

export default async function ProductPage({ params, searchParams }: {
  params: Promise<{ knowledgeBaseId: string }>
  searchParams: Promise<{ done?: string }>
}) {
  const id = pageID((await params).knowledgeBaseId)
  const base = await ownedBase(id).catch(missing)
  const payload = await cms()
  const [{ docs: versions }, { docs: notes }, { done }] = await Promise.all([
    payload.find({ collection: 'product-versions', depth: 0, sort: '-id', limit: 5, where: { base: { equals: id } } }),
    payload.find({
      collection: 'notes', depth: 0, sort: ['position', 'id'], pagination: false,
      where: { base: { equals: id } },
      select: { title: true, status: true, restricted: true, audience: true, position: true },
    }),
    searchParams,
  ])
  const latest = versions[0]
  const newNote = !base.restricted && (
    <Link className="btn" href={`/kb-note-edit/new?base=${id}`}>新建笔记</Link>
  )
  const draft = productDraft(base)
  const active = base.saleStatus === 'active'
  const noteMessage = done === 'published' || done === 'withdrawn'
  const message = done && messages.get(done)
  return <>
    <Back />
    <header className={styles.bar}>
      <div>
        <span className="eyebrow">知识库管理</span>
        <h1>{base.effectiveVersion ? base.title : draft.title}</h1>
      </div>
      {base.effectiveVersion && !base.restricted && <Link href={`/kb-profile/${id}`} className={styles.back}>查看读者页面</Link>}
    </header>
    {message && !noteMessage && <p role="status" className="notice">{message}</p>}
    <div className={styles.columns}>
      <div className="stack">
        <section id="sale" className={cn('panel stack', styles.sale)}>
          <div className={styles.bar}><h2>销售管理</h2><SaleState base={base} /></div>
          {base.effectiveVersion ? <>
            <p>当前生效 · {terms(base)}</p>
            {base.restricted || base.saleBlocked ? <p className="notice">平台限制解除后才能重新开售。</p> : <>
              <p className="muted">{active ? '停售只会关闭新订单，已订阅的读者可继续阅读。' : '审核通过后需手动开始销售。'}</p>
              <CreatorForm label="销售管理" primary={active ? '停止销售' : '开始销售'}
                tone={active ? 'danger' : 'ink'}
                confirmation={active ? '停止接收新订单，已订阅的读者可继续阅读。' : `读者将可以按当前价格订阅。生效价格为 ${terms(base)}。`}
                command={{ type: 'sale', status: active ? 'stopped' : 'active', id, version: relationID(base.effectiveVersion) }} />
            </>}
          </> : <p className="muted">{base.restricted ? '此知识库已被限制，暂时不能开售。' : latest?.status === 'pending'
            ? '商品正在审核。通过后即可在这里开售。'
            : <>请先<a href="#product">完善商品草稿并送审</a>，通过后即可在这里开售。</>}</p>}
        </section>
        <section id="notes" className="panel stack">
          <div className={styles.bar}>
            <h2>笔记目录 · {notes.length}</h2>
            {notes.length > 0 && newNote}
          </div>
          {noteMessage && <p role="status" className="notice">{message}</p>}
          {!base.effectiveVersion && <p className="muted">首次商品审核通过后，读者才能访问已发布的笔记。</p>}
          {notes.length ? <ol className={styles.list}>
            {notes.map(note => <li key={note.id}>
              <Link className={styles.note} href={`/kb-note-edit/${note.id}`}>
                <span className="muted">{String(note.position).padStart(2, '0')}</span>
                <div>
                  <strong>{note.title}</strong>
                  <p className="muted">{note.audience === 'public' ? '公开' : '需订阅'} · {note.restricted ? '已限制' :
                    { draft: '草稿', published: '已发布', withdrawn: '已撤回' }[note.status]}</p>
                </div>
                <span aria-hidden="true">→</span>
              </Link>
            </li>)}
          </ol> : <div className={styles.empty}>
            <p className="muted">{base.restricted ? '暂无笔记。平台解除限制后才能新建笔记。' : '还没有笔记。第一篇可以先存为草稿。'}</p>
            {base.restricted ? <Back /> : newNote}
          </div>}
        </section>
      </div>
      <div className="stack">
        <section id="product" className="panel stack">
          <h2>商品草稿</h2>
          {base.restricted ? <p className="notice">此知识库已被限制，暂时无法编辑。</p>
            : latest?.status === 'pending' ? <>
              <p className="notice">待审核 · 送审内容已锁定。审核通过后，新版本将生效并暂停销售。</p>
              <h3>{latest.title}</h3><p>{latest.description}</p>
              <p className="muted">{latest.category} · {terms(latest)}</p>
            </> : <>
              {latest?.status === 'rejected' && <p className="error">已退回 · {latest.reason}。请修改后重新提交。</p>}
              <p className="muted">保存草稿不会改变读者看到的内容。提交后，草稿将锁定至审核结束。新版本通过后需要重新开售。</p>
              <CreatorForm key={base.updatedAt} command={{ type: 'product', id, updatedAt: base.updatedAt }} label="商品草稿"
                confirmation="审核结束前无法再修改商品。审核通过后，新版本会生效并暂停销售，需要手动开售。"
                secondary="保存草稿" primary="提交审核">
                <ProductInputs draft={draft} />
              </CreatorForm>
            </>}
        </section>
        {versions.length > 0 && <section className="panel stack">
          <h2>最近送审记录</h2>
          <ul className={styles.list}>
            {versions.map(version => <li key={version.id} className={styles.bar}>
              <div className={styles.item}><strong>{version.title}</strong><p className="muted">{terms(version)}</p></div>
              <span className={styles.tag} data-state={version.status}>{{ pending: '待审核', approved: '已通过', rejected: '已退回' }[version.status]}</span>
            </li>)}
          </ul>
        </section>}
      </div>
    </div>
  </>
}
