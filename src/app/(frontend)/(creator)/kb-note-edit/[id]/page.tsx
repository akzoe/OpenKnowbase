import { noteDraft, ownedBase, ownedNote, productDraft } from '@/lib/creator'
import { cn } from '@/lib/cn'
import { CreatorForm } from '../../CreatorForm'
import { Back, missing, pageID } from '../../ui'
import styles from '../../creator.module.css'

export const metadata = { title: '编辑笔记' }

export default async function NoteEditor({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ base?: string; done?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const { note, base } = id === 'new'
    ? { base: await ownedBase(pageID(query.base)).catch(missing), note: null }
    : await ownedNote(pageID(id)).catch(missing)
  const draft = note && noteDraft(note)
  const live = note?.status === 'published'
  const withdrawn = note?.status === 'withdrawn'
  const locked = base.restricted || note?.restricted || withdrawn
  return <div className={cn('stack', styles.focus)}>
    <Back id={base.id} />
    <header>
      <span className="eyebrow">{base.effectiveVersion ? base.title : productDraft(base).title}</span>
      <h1>{locked ? '查看笔记' : note ? '编辑笔记' : '新建笔记'}</h1>
    </header>
    {query.done === 'saved' && <p role="status" className="notice">笔记草稿已保存。</p>}
    <section className="panel stack">
      {locked ? <>
        <p className="notice">{withdrawn ? '笔记已撤回，无法再次发布。' : '此内容已被限制，暂时无法编辑。'}</p>
        {note && <><h2>{note.title}</h2><p className={styles.body}>{note.body}</p></>}
      </> : <>
        <p className="muted">{live ? '草稿仅自己可见。发布修改后，读者才能看到新内容。' : '以下各项均为必填。你可以先保存草稿，准备好后再发布。'}</p>
        <CreatorForm command={{ type: 'note', base: base.id, id: note?.id ?? null, updatedAt: note?.updatedAt ?? null }} label="编辑笔记"
          confirmation={live ? '修改将替换读者看到的内容。请核对正文和摘要。' : '发布后无法更改可见性。请核对是否公开，以及摘要中是否包含付费内容。'}
          key={note?.updatedAt || 'new'} secondary="保存草稿" primary={live ? '发布修改' : '发布笔记'}>
          <label className="field" htmlFor="title">笔记标题
            <input name="title" id="title" required maxLength={160} defaultValue={draft?.title} />
          </label>
          <div className="field">
            <label htmlFor="summary">摘要</label>
            <span className="muted" id="summary-hint">摘要会显示在目录中，请勿透露付费正文。</span>
            <textarea name="summary" id="summary" aria-describedby="summary-hint" required maxLength={500} rows={3} defaultValue={draft?.summary} />
          </div>
          <fieldset className={styles.group}>
            <legend>可见性</legend>
            <p className="muted" id="audience-hint">发布后无法更改可见性。</p>
            <div className={styles.options}>
              {(['members', 'public'] as const).map(value => <label className={styles.option} key={value} htmlFor={value}>
                <input id={value} name="audience" type="radio" value={value} required
                  aria-describedby="audience-hint" disabled={live && note.audience !== value}
                  defaultChecked={(draft?.audience || 'members') === value} />
                {value === 'members' ? '需订阅' : '公开'}
              </label>)}
            </div>
          </fieldset>
          <label className="field" htmlFor="position">目录排序（从 0 开始，数字小的排在前面）
            <input name="position" id="position" type="number" inputMode="numeric" min={0} step={1}
              required defaultValue={draft?.position ?? 1} />
          </label>
          <label className="field" htmlFor="body">正文
            <textarea name="body" id="body" className={styles.body} rows={15} required maxLength={100000}
              placeholder="在这里编写正文" defaultValue={draft?.body} />
          </label>
        </CreatorForm>
      </>}
    </section>
    {live && !locked && <section className={cn('panel', styles.withdraw)}>
      <CreatorForm command={{ type: 'withdraw', id: note.id, updatedAt: note.updatedAt }}
        label="撤回笔记" primary="撤回笔记" tone="danger"
        confirmation={`《${note.title}》将移出目录，不能再次发布。符合条件的已有订阅读者仍可阅读最后发布的内容。`}>
        <p>撤回后，笔记将移出目录，不能再次发布。</p>
      </CreatorForm>
    </section>}
  </div>
}
