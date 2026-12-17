'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { priceInFen } from '@/packages/publishing/price'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import styles from './manage.module.css'

type Props = {
  path: string
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  next: string
  label: string
  fixed?: Record<string, string | number | boolean>
  children: ReactNode
}

function values(form: FormData) {
  const input: Record<string, string | number | boolean | null> = {}
  for (const [name, value] of form) {
    if (typeof value !== 'string') continue
    if (name === 'price30' || name === 'price365') {
      input[name] = priceInFen(value)
    } else if (['position', 'sectionId', 'creatorId'].includes(name)) {
      input[name] = value ? Number(value) : null
    } else if (['publish', 'submit', 'confirm'].includes(name)) {
      input[name] = value === 'yes'
    } else input[name] = name === 'cover' && !value ? null : value
  }
  return input
}

export function Editor({ path, method, next, label, fixed, children }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter)
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v2/admin/kbs' + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values(data), ...fixed }),
      })
      const result = (await response.json()) as { data?: { id: number } | null }
      if (response.ok && result.data?.id && Number.isSafeInteger(result.data.id)) {
        const destination = new URL(next.replace(':id', String(result.data.id)), location.origin)
        destination.searchParams.set('result', 'saved')
        location.assign(destination)
        return
      }
      setError(
        response.status === 401 || response.status === 403
          ? '请重新登录管理员账户。'
          : response.status === 409
            ? '未保存。请检查记录是否有更新、同名栏目或待审核版本。请先复制修改内容再刷新。'
            : response.status === 400
              ? '请检查必填字段、金额和排序。'
              : '未能确认结果，请刷新核对记录。',
      )
    } catch {
      setError('网络异常，请先核对记录再重试。')
    }
    setBusy(false)
  }
  return (
    <form method="post" aria-label={label} onSubmit={save} className={styles.editor}>
      <fieldset disabled={busy}>{children}</fieldset>
      {busy && <p role="status">正在保存…</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </form>
  )
}

export function Remove({
  path,
  next,
  updatedAt,
  title,
  effect,
}: {
  path: string
  next: string
  updatedAt: string
  title: string
  effect: string
}) {
  return (
    <details className={styles.remove}>
      <summary>删除{title}</summary>
      <Editor label={'删除' + title} method="DELETE" path={path} next={next} fixed={{ updatedAt }}>
        <p>{effect}</p>
        <label className="field">
          删除原因
          <input name="reason" required maxLength={500} />
        </label>
        <ConfirmSubmit name="confirm" value="yes" className="btn secondary" danger
          title={`确认删除${title}？`} description={effect} confirmLabel="确定删除" cancelLabel="取消">
          确认删除{title}
        </ConfirmSubmit>
      </Editor>
    </details>
  )
}
