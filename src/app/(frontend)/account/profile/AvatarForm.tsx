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
      setError('Your profile photo must be 5 MB or smaller.')
      return
    }
    setPending(true)
    try {
      const response = await fetch(endpoint, { method: body ? 'POST' : 'DELETE', body })
      const result = await response.json() as {
        data?: { avatarUrl: string | null }; error?: { message: string }
      }
      if (!response.ok || !result.data) {
        setError(result.error?.message || 'Couldn’t update your photo. Try again later.')
        return
      }
      setUrl(result.data.avatarUrl)
      setNotice(body ? 'Profile photo updated.' : 'Profile photo removed.')
      form.current?.reset()
    } catch {
      setError('Couldn’t update your photo. Check your connection and try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form ref={form} action={endpoint} method="post" encType="multipart/form-data"
      className={styles.avatar} aria-label="Profile photo"
      onSubmit={(event) => {
        event.preventDefault()
        const { submitter } = event.nativeEvent as SubmitEvent
        const removing = submitter instanceof HTMLButtonElement && submitter.value === 'remove'
        void update(removing ? undefined : new FormData(event.currentTarget))
      }}>
      <div className="row">
        {url ? (
          <Image alt="Current photo" src={url} width={72} height={72} unoptimized className={styles.portrait} />
        ) : (
          <span className={styles.portrait} aria-hidden="true">{Array.from(name)[0]}</span>
        )}
        <label htmlFor="avatar-file">Choose a photo</label>
      </div>
      <small className="muted" id="avatar-hint">JPG, PNG or WebP up to 5 MB. Only you can see it.</small>
      <input type="file" name="file" id="avatar-file" aria-describedby="avatar-hint"
        accept="image/jpeg,image/png,image/webp" required disabled={pending} />
      <div className="row">
        <button className="btn secondary" type="submit" disabled={pending}>
          {pending ? 'Processing…' : 'Upload photo'}
        </button>
        {url && (
          <ConfirmSubmit
            className="btn secondary"
            name="action"
            value="remove"
            danger
            formNoValidate
            disabled={pending}
            title="Remove profile photo?"
            description="Your current photo will be deleted. To restore it, upload it again."
            confirmLabel="Remove"
          >
            Remove photo
          </ConfirmSubmit>
        )}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
    </form>
  )
}
