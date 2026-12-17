'use client'

import Image from 'next/image'
import { useRef, useState } from 'react'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import styles from '../../_identity/identity.module.css'

const endpoint = '/api/v1/account/avatar'

export function AvatarForm({ initial, name }: { initial: string | null; name: string }) {
  const form = useRef<HTMLFormElement>(null)
  const [url, setUrl] = useState(initial)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function update(body?: FormData) {
    if (pending) return
    setError('')
    setNotice('')
    const file = body?.get('file')
    if (file instanceof File && file.size > 5 * 1024 * 1024) {
      setError('头像不能超过 5 MB。')
      return
    }
    setPending(true)
    try {
      const response = await fetch(endpoint, { method: body ? 'POST' : 'DELETE', body })
      const result = await response.json() as {
        data?: { avatarUrl: string | null }; error?: { message: string }
      }
      if (!response.ok || !result.data) {
        setError(result.error?.message || '头像未更新，请稍后重试。')
        return
      }
      setUrl(result.data.avatarUrl)
      setNotice(body ? '头像已更新。' : '头像已移除。')
      form.current?.reset()
    } catch {
      setError('头像未更新，请检查网络连接后重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <form ref={form} action={endpoint} method="post" encType="multipart/form-data"
      className={styles.avatar} aria-label="账户头像"
      onSubmit={(event) => {
        event.preventDefault()
        const { submitter } = event.nativeEvent as SubmitEvent
        const removing = submitter instanceof HTMLButtonElement && submitter.value === 'remove'
        void update(removing ? undefined : new FormData(event.currentTarget))
      }}>
      <div className="row">
        {url ? (
          <Image alt="当前头像" src={url} width={72} height={72} unoptimized className={styles.portrait} />
        ) : (
          <span className={styles.portrait} aria-hidden="true">{Array.from(name)[0]}</span>
        )}
        <label htmlFor="avatar-file">选择头像</label>
      </div>
      <small className="muted" id="avatar-hint">JPG、PNG 或 WebP，最大 5 MB。仅自己可见。</small>
      <input type="file" name="file" id="avatar-file" aria-describedby="avatar-hint"
        accept="image/jpeg,image/png,image/webp" required disabled={pending} />
      <div className="row">
        <button className="btn secondary" type="submit" disabled={pending}>
          {pending ? '处理中…' : '上传头像'}
        </button>
        {url && (
          <ConfirmSubmit
            className="btn secondary"
            name="action"
            value="remove"
            danger
            formNoValidate
            disabled={pending}
            title="确认移除头像？"
            description="当前头像将被删除。需要恢复时，请重新上传图片。"
            confirmLabel="确定移除"
          >
            移除头像
          </ConfirmSubmit>
        )}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
    </form>
  )
}
