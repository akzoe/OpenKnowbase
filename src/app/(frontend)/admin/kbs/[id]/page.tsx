import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireRole } from '@/packages/identity/session'
import { availableCreators, adminBase, adminSections, adminNotes, adminNote } from '@/packages/publishing/admin'
import { cn } from '@/lib/cn'
import { AdminNav, type PageProps } from '../../workspace'
import workspace from '../../workspace.module.css'
import { Editor, Remove } from './form'
import styles from './manage.module.css'

export const metadata = { title: '管理知识库' }
type Base = NonNullable<Awaited<ReturnType<typeof adminBase>>>
type Sections = Awaited<ReturnType<typeof adminSections>>
const home = '/admin/kbs'

function key(value: string | string[]) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) notFound()
  return Number(value)
}

async function Settings({ base }: { base: Base | null }) {
  const draft = base?.draft ?? base
  const creators = base ? [] : await availableCreators()
  if (!base && !creators.length)
    return (
      <p>
        暂无可用的创作者。<Link href="/admin/users?view=requested">查看创作者申请</Link>
      </p>
    )
  const path = base ? '/' + base.id : ''
  const active = base?.saleStatus === 'active'
  const covers = ['01', '02', '03', '04', '05', '06', '07', '08', 'reading'].map(
    (name) => '/covers/' + name + '.svg',
  )
  if (base?.cover && !covers.includes(base.cover)) covers.push(base.cover)
  return (
    <>
      {base?.pending && (
        <p className="notice">
          版本 #{base.pending} 正在审核。<Link href="/admin/content-review">前往内容审核</Link>
        </p>
      )}
      {base?.version && (
        <div className={styles.line}>
          <div>
            <strong>
              生效版本 #{base.version} · {active ? '在售' : '已停售'}
            </strong>
            <p className="muted">
              {base.title} · 30 天 ¥{(base.price30 / 100).toFixed(2)} · 365 天 ¥{(base.price365 / 100).toFixed(2)}
            </p>
          </div>
          {base.saleBlocked && !active ? (
            <span>已强制停售</span>
          ) : (
            <Editor
              label="销售状态"
              path={path + '/sale'}
              method="PATCH"
              next={home + path}
              fixed={{ updatedAt: base.updatedAt, version: base.version, status: active ? 'stopped' : 'active' }}
            >
              <button className="btn secondary">{active ? '停止销售' : '开售生效版本'}</button>
            </Editor>
          )}
        </div>
      )}
      <Editor
        label="知识库设置"
        path={path}
        method={base ? 'PUT' : 'POST'}
        next={home + '/:id'}
        fixed={base ? { updatedAt: base.updatedAt } : undefined}
      >
        {!base && (
          <label className="field">
            所属创作者
            <select name="creatorId" required defaultValue="">
              <option value="" disabled>
                选择创作者
              </option>
              {creators.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} #{c.id}
                </option>
              ))}
            </select>
            <small>创建后归属固定，订单分成按该创作者计算。</small>
          </label>
        )}
        <label className="field">
          知识库名称
          <input required name="title" maxLength={120} defaultValue={draft?.title} />
        </label>
        <div className="field">
          <label htmlFor="kb-description">简介</label>
          <textarea id="kb-description" required name="description" rows={4} maxLength={3000} defaultValue={draft?.description} />
        </div>
        <div className={styles.pair}>
          <label className="field">
            全站分类
            <input required name="category" maxLength={40} defaultValue={draft?.category} />
          </label>
          <label className="field">
            封面
            <select name="cover" defaultValue={base?.cover ?? ''}>
              <option value="">默认封面</option>
              {covers.map((cover) => (
                <option key={cover} value={cover}>
                  {cover.slice(8).split('.')[0]}
                </option>
              ))}
            </select>
          </label>
          {(['price30', 'price365'] as const).map((name) => (
            <label className="field" key={name}>
              {name === 'price30' ? '30 天价格（元）' : '365 天价格（元）'}
              <input
                name={name}
                inputMode="decimal"
                pattern="[0-9]+([.][0-9]{1,2})?"
                required
                defaultValue={((draft?.[name] ?? 0) / 100).toFixed(2)}
              />
            </label>
          ))}
        </div>
        <small className="muted">
          价格为 0
          时不提供该期限。送审需至少一个正价，且与上次提交和生效版本不同。封面保存后立即更新，其他设置审核通过后生效。
        </small>
        {!base?.pending && (
          <div className="row">
            <button type="submit" name={base ? 'submit' : undefined} value="no" className="btn primary">
              {base ? '保存草稿' : '创建知识库'}
            </button>
            {base && (
              <button className="btn secondary" name="submit" value="yes">
                提交审核
              </button>
            )}
          </div>
        )}
      </Editor>
      {base && !base.pending && (
        <Remove
          title="知识库"
          path={path}
          updatedAt={base.updatedAt}
          next={home + '?view=archived'}
          effect="知识库将移至回收站并停止销售。已有订单和有效订阅保留，恢复后需重新开售。"
        />
      )}
    </>
  )
}

function SectionForm({ base, section }: { base: number; section?: Sections[number] }) {
  const path = '/' + base + '/sections' + (section ? '/' + section.id : '')
  const next = home + '/' + base + '?tab=sections'
  return (
    <div className={styles.block}>
      <h2>{section ? section.title + ' · ' + section.count + ' 篇' : '新建栏目'}</h2>
      <Editor
        path={path}
        next={next}
        method={section ? 'PUT' : 'POST'}
        label={section ? '编辑栏目 ' + section.title : '新建栏目'}
        fixed={section ? { updatedAt: section.updatedAt } : undefined}
      >
        <div className={styles.sectionFields}>
          <label className="field">
            栏目名称
            <input required name="title" maxLength={80} defaultValue={section?.title} />
          </label>
          <label className="field">
            排序
            <input required name="position" type="number" min={0} defaultValue={section?.position ?? 0} />
          </label>
          <button className={section ? 'btn secondary' : 'btn primary'}>
            {section ? '保存栏目' : '添加栏目'}
          </button>
        </div>
      </Editor>
      {section &&
        (section.count ? (
          <small className="muted">如需删除，请先在内容中移走该栏目的笔记。</small>
        ) : (
          <Remove
            title="栏目"
            path={path}
            next={next}
            updatedAt={section.updatedAt}
            effect="此空栏目将永久删除。"
          />
        ))}
    </div>
  )
}

async function Notes({
  base,
  sections,
  selected,
}: {
  base: number
  sections: Sections
  selected?: string | string[]
}) {
  const next = home + '/' + base + '?tab=notes'
  const path = '/' + base + '/notes'
  if (!selected) {
    const notes = await adminNotes(base)
    const names = new Map(sections.map((s) => [s.id, s.title]))
    return (
      <>
        <div className={styles.line}>
          <h2>全部内容 · {notes.length} 篇</h2>
          <Link href={next + '&note=new'} className="btn primary">
            新建笔记
          </Link>
        </div>
        {!notes.length && <p className="muted">还没有笔记。新建时可选择栏目和阅读范围。</p>}
        {notes.map((n) => (
          <article key={n.id} className={styles.line}>
            <div>
              <h3>{n.title}</h3>
              <p className="muted">
                {names.get(n.sectionId ?? 0) ?? '未分栏'} · 排序 {n.position} ·{' '}
                {n.audience === 'public' ? '公开' : '会员'} ·{' '}
                {n.restricted ? '已限制阅读' : n.status === 'published' ? '已发布' : '草稿'}
              </p>
            </div>
            {!n.restricted && (
              <Link className="btn secondary" href={next + '&note=' + n.id} prefetch={false}>
                编辑笔记
              </Link>
            )}
          </article>
        ))}
      </>
    )
  }
  const note = selected === 'new' ? null : await adminNote(base, key(selected))
  if (!note && selected !== 'new') notFound()
  if (note?.restricted) return <p>此笔记已限制阅读，解除限制后可编辑。</p>
  const fields = note?.draft ?? note
  const live = note?.status === 'published'
  const url = path + (note ? '/' + note.id : '')
  return (
    <>
      <div className={styles.line}>
        <h2>{note ? '编辑笔记' : '新建笔记'}</h2>
        <Link href={next}>返回内容列表</Link>
      </div>
      {note?.draft && <p className="notice">正在编辑未发布的草稿，发布将替换当前正文。</p>}
      <Editor
        label="笔记内容"
        method={note ? 'PUT' : 'POST'}
        path={url}
        next={next}
        fixed={note ? { updatedAt: note.updatedAt } : undefined}
      >
        <label className="field">
          标题
          <input required name="title" maxLength={160} defaultValue={fields?.title} />
        </label>
        <div className={styles.pair}>
          <label className="field">
            所属栏目
            <select name="sectionId" defaultValue={note?.sectionId ?? ''}>
              <option value="">未分栏</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            栏内排序
            <input type="number" min={0} required name="position" defaultValue={fields?.position ?? 0} />
          </label>
        </div>
        <label className="field">
          阅读范围
          <select name="audience" defaultValue={fields?.audience ?? 'members'}>
            {(!live || note.audience === 'members') && <option value="members">仅会员</option>}
            {(!live || note.audience === 'public') && <option value="public">公开</option>}
          </select>
          <small>发布后不能更改阅读范围。摘要对所有人可见。</small>
        </label>
        <div className="field">
          <label htmlFor="kb-summary">公开摘要</label>
          <textarea id="kb-summary" name="summary" rows={3} maxLength={500} required defaultValue={fields?.summary} />
        </div>
        <div className="field">
          <label htmlFor="kb-body">正文</label>
          <textarea id="kb-body" name="body" required rows={14} maxLength={100000} defaultValue={fields?.body} />
        </div>
        <div className="row">
          {!live && (
            <button className="btn secondary" name="publish" value="no">
              保存草稿
            </button>
          )}
          <button className="btn primary" name="publish" value="yes">
            {live ? '更新已发布笔记' : '发布笔记'}
          </button>
        </div>
      </Editor>
      {note && (
        <Remove
          title="笔记"
          path={url}
          next={next}
          updatedAt={note.updatedAt}
          effect="笔记将从目录撤回，无法继续编辑。撤回前已有阅读权的订阅者在有效期内仍可阅读已发布的内容。"
        />
      )}
    </>
  )
}

export default async function ManagePage({
  params,
  searchParams,
}: PageProps & { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireRole('admin', home + '/' + id)
  const query = await searchParams
  const base = id === 'new' ? null : await adminBase(key(id))
  if (!base && id !== 'new') notFound()
  const tab = query.note ? 'notes' : query.tab === 'sections' || query.tab === 'notes' ? query.tab : 'settings'
  const sections =
    base && !base.archivedAt && !base.restricted && tab !== 'settings' ? await adminSections(base.id) : []
  return (
    <main className={cn('wrap page', workspace.workspace)}>
      <AdminNav section="kbs" />
      <section className={cn(workspace.content, styles.manage)}>
        <header>
          <Link href={home}>← 知识库管理</Link>
          <h1>{base?.title ?? '新建知识库'}</h1>
          {base && (
            <p className="muted">
              知识库 #{base.id} · {base.author} #{base.creatorId} ·{' '}
              {base.archivedAt
                ? '已删除'
                : base.saleBlocked
                  ? '强制停售'
                  : base.saleStatus === 'active'
                    ? '在售'
                    : '已停售'}
            </p>
          )}
        </header>
        {query.result === 'saved' && (
          <p role="status" className="notice">
            操作成功。
          </p>
        )}
        {base?.archivedAt ? (
          <Editor
            label="恢复知识库"
            method="POST"
            path={'/' + id + '/restore'}
            next={home + '/' + id}
            fixed={{ updatedAt: base.updatedAt }}
          >
            <p>恢复后保留原有栏目和笔记，销售状态为已停售。</p>
            <button className="btn primary">恢复知识库</button>
          </Editor>
        ) : base?.restricted ? (
          <p>该知识库已限制阅读。请先在管理列表中解除限制。</p>
        ) : (
          <>
            {base && (
              <nav aria-label="知识库管理选项" className={workspace.filters}>
                {Object.entries({ settings: '设置', sections: '栏目', notes: '内容' }).map(([name, title]) => (
                  <Link
                    key={name}
                    href={home + '/' + id + '?tab=' + name}
                    aria-current={tab === name ? 'page' : undefined}
                  >
                    {title}
                  </Link>
                ))}
              </nav>
            )}
            {!base || tab === 'settings' ? (
              <Settings base={base} />
            ) : tab === 'sections' ? (
              <>
                <p className="muted">
                  按排序从小到大显示。同序按创建先后排列，未分栏笔记排在最后。空栏目不在前台显示。
                </p>
                <SectionForm base={base.id} />
                {sections.map((section) => (
                  <SectionForm key={section.id} base={base.id} section={section} />
                ))}
              </>
            ) : (
              <Notes base={base.id} sections={sections} selected={query.note} />
            )}
          </>
        )}
      </section>
    </main>
  )
}
