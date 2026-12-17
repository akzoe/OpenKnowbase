import Link from 'next/link'
import { cms } from '@/lib/cms'
import { cn } from '@/lib/cn'
import { ownedBase, productDraft, relationID } from '@/lib/creator'
import { CreatorForm } from '../../CreatorForm'
import { Back, missing, pageID, ProductInputs, SaleState, terms } from '../../ui'
import styles from '../../creator.module.css'

export const metadata = { title: 'Manage knowledge base' }

const messages = new Map([
  ['created', 'Knowledge base created. Write notes or submit your listing for review.'],
  ['saved', 'Listing draft saved.'], ['submitted', 'Listing submitted for review.'],
  ['active', 'Sales started.'], ['stopped', 'Sales stopped.'],
  ['published', 'Note published.'], ['withdrawn', 'Note withdrawn.'],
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
    <Link className="btn" href={`/kb-note-edit/new?base=${id}`}>New note</Link>
  )
  const draft = productDraft(base)
  const active = base.saleStatus === 'active'
  const noteMessage = done === 'published' || done === 'withdrawn'
  const message = done && messages.get(done)
  return <>
    <Back />
    <header className={styles.bar}>
      <div>
        <span className="eyebrow">Manage knowledge base</span>
        <h1>{base.effectiveVersion ? base.title : draft.title}</h1>
      </div>
      {base.effectiveVersion && !base.restricted && <Link href={`/kb-profile/${id}`} className={styles.back}>View as reader</Link>}
    </header>
    {message && !noteMessage && <p role="status" className="notice">{message}</p>}
    <div className={styles.columns}>
      <div className="stack">
        <section id="sale" className={cn('panel stack', styles.sale)}>
          <div className={styles.bar}><h2>Sales</h2><SaleState base={base} /></div>
          {base.effectiveVersion ? <>
            <p>Active · {terms(base)}</p>
            {base.restricted || base.saleBlocked ? <p className="notice">The platform must lift the restriction before you can resume sales.</p> : <>
              <p className="muted">{active ? 'Stopping sales blocks new orders. Existing subscribers can keep reading.' : 'Start sales manually after approval.'}</p>
              <CreatorForm label="Sales" primary={active ? 'Stop sales' : 'Start sales'}
                tone={active ? 'danger' : 'ink'}
                confirmation={active ? 'Stop accepting new orders. Existing subscribers can keep reading.' : `Readers will be able to subscribe at the current price of ${terms(base)}.`}
                command={{ type: 'sale', status: active ? 'stopped' : 'active', id, version: relationID(base.effectiveVersion) }} />
            </>}
          </> : <p className="muted">{base.restricted ? 'Sales are unavailable while this knowledge base is restricted.' : latest?.status === 'pending'
            ? 'Your listing is under review. You can start sales here after approval.'
            : <>First, <a href="#product">complete and submit your listing</a>. You can start sales here after approval.</>}</p>}
        </section>
        <section id="notes" className="panel stack">
          <div className={styles.bar}>
            <h2>Notes · {notes.length}</h2>
            {notes.length > 0 && newNote}
          </div>
          {noteMessage && <p role="status" className="notice">{message}</p>}
          {!base.effectiveVersion && <p className="muted">Readers can access published notes once your first listing is approved.</p>}
          {notes.length ? <ol className={styles.list}>
            {notes.map(note => <li key={note.id}>
              <Link className={styles.note} href={`/kb-note-edit/${note.id}`}>
                <span className="muted">{String(note.position).padStart(2, '0')}</span>
                <div>
                  <strong>{note.title}</strong>
                  <p className="muted">{note.audience === 'public' ? 'Public' : 'Subscribers only'} · {note.restricted ? 'Restricted' :
                    { draft: 'Draft', published: 'Published', withdrawn: 'Withdrawn' }[note.status]}</p>
                </div>
                <span aria-hidden="true">→</span>
              </Link>
            </li>)}
          </ol> : <div className={styles.empty}>
            <p className="muted">{base.restricted ? 'No notes yet. You can add notes once the platform lifts the restriction.' : 'No notes yet. You can save your first note as a draft.'}</p>
            {base.restricted ? <Back /> : newNote}
          </div>}
        </section>
      </div>
      <div className="stack">
        <section id="product" className="panel stack">
          <h2>Listing draft</h2>
          {base.restricted ? <p className="notice">Editing is unavailable while this knowledge base is restricted.</p>
            : latest?.status === 'pending' ? <>
              <p className="notice">In review · The submitted listing is locked. Approval activates this version and pauses sales.</p>
              <h3>{latest.title}</h3><p>{latest.description}</p>
              <p className="muted">{latest.category} · {terms(latest)}</p>
            </> : <>
              {latest?.status === 'rejected' && <p className="error">Returned · {latest.reason}. Revise and resubmit.</p>}
              <p className="muted">Saving a draft won’t change what readers see. Submission locks the draft during review. Restart sales after approval.</p>
              <CreatorForm key={base.updatedAt} command={{ type: 'product', id, updatedAt: base.updatedAt }} label="Listing draft"
                confirmation="You can’t edit the listing during review. Approval activates this version and pauses sales until you restart them."
                secondary="Save draft" primary="Submit for review">
                <ProductInputs draft={draft} />
              </CreatorForm>
            </>}
        </section>
        {versions.length > 0 && <section className="panel stack">
          <h2>Recent submissions</h2>
          <ul className={styles.list}>
            {versions.map(version => <li key={version.id} className={styles.bar}>
              <div className={styles.item}><strong>{version.title}</strong><p className="muted">{terms(version)}</p></div>
              <span className={styles.tag} data-state={version.status}>{{ pending: 'In review', approved: 'Approved', rejected: 'Returned' }[version.status]}</span>
            </li>)}
          </ul>
        </section>}
      </div>
    </div>
  </>
}
