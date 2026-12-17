import { noteDraft, ownedBase, ownedNote, productDraft } from '@/packages/publishing/author'
import { cn } from '@/lib/cn'
import { CreatorForm } from '../../CreatorForm'
import { Back, missing, pageID } from '../../ui'
import styles from '../../creator.module.css'

export const metadata = { title: 'Edit note' }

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
      <h1>{locked ? 'View note' : note ? 'Edit note' : 'New note'}</h1>
    </header>
    {query.done === 'saved' && <p role="status" className="notice">Note draft saved.</p>}
    <section className="panel stack">
      {locked ? <>
        <p className="notice">{withdrawn ? 'This note has been withdrawn and can’t be republished.' : 'Editing is unavailable while this content is restricted.'}</p>
        {note && <><h2>{note.title}</h2><p className={styles.body}>{note.body}</p></>}
      </> : <>
        <p className="muted">{live ? 'Only you can see the draft. Publish your changes to show them to readers.' : 'All fields are required. Save a draft and publish when ready.'}</p>
        <CreatorForm command={{ type: 'note', base: base.id, id: note?.id ?? null, updatedAt: note?.updatedAt ?? null }} label="Edit note"
          confirmation={live ? 'Your changes will replace the published version. Check the text and summary.' : 'Visibility can’t change after publication. Check who can read the note and keep paid content out of the summary.'}
          key={note?.updatedAt || 'new'} secondary="Save draft" primary={live ? 'Publish changes' : 'Publish note'}>
          <label className="field" htmlFor="title">Note title
            <input name="title" id="title" required maxLength={160} defaultValue={draft?.title} />
          </label>
          <div className="field">
            <label htmlFor="summary">Summary</label>
            <span className="muted" id="summary-hint">Readers can see this summary in the contents. Leave out paid content.</span>
            <textarea name="summary" id="summary" aria-describedby="summary-hint" required maxLength={500} rows={3} defaultValue={draft?.summary} />
          </div>
          <fieldset className={styles.group}>
            <legend>Visibility</legend>
            <p className="muted" id="audience-hint">Visibility can’t change after publication.</p>
            <div className={styles.options}>
              {(['members', 'public'] as const).map(value => <label className={styles.option} key={value} htmlFor={value}>
                <input id={value} name="audience" type="radio" value={value} required
                  aria-describedby="audience-hint" disabled={live && note.audience !== value}
                  defaultChecked={(draft?.audience || 'members') === value} />
                {value === 'members' ? 'Subscribers only' : 'Public'}
              </label>)}
            </div>
          </fieldset>
          <label className="field" htmlFor="position">Display order (start at 0, lower numbers first)
            <input name="position" id="position" type="number" inputMode="numeric" min={0} step={1}
              required defaultValue={draft?.position ?? 1} />
          </label>
          <label className="field" htmlFor="body">Note text
            <textarea name="body" id="body" className={styles.body} rows={15} required maxLength={100000}
              placeholder="Write your note here" defaultValue={draft?.body} />
          </label>
        </CreatorForm>
      </>}
    </section>
    {live && !locked && <section className={cn('panel', styles.withdraw)}>
      <CreatorForm command={{ type: 'withdraw', id: note.id, updatedAt: note.updatedAt }}
        label="Withdraw note" primary="Withdraw note" tone="danger"
        confirmation={`“${note.title}” will be removed from the contents and can’t be republished. Eligible subscribers can still read the last published version.`}>
        <p>Withdrawing removes the note from the contents. You can’t republish it.</p>
      </CreatorForm>
    </section>}
  </div>
}
