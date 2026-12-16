'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  createBase, CreatorError, requestCreator, saveNote, saveProduct, setSale, withdrawNote, yuanToFen,
} from '@/lib/creator'

export type Command =
  | { type: 'apply'; invitation: number }
  | { type: 'create' }
  | { type: 'product'; id: number; updatedAt: string }
  | { type: 'sale'; id: number; version: number; status: 'active' | 'stopped' }
  | { type: 'note'; base: number; id: number | null; updatedAt: string | null }
  | { type: 'withdraw'; id: number; updatedAt: string }

async function run(command: Command, data: FormData) {
  function value(key: string) {
    const item = data.get(key)
    if (typeof item !== 'string') throw new CreatorError('请检查表单，补全必填项。')
    return item
  }

  switch (command.type) {
    case 'apply':
      if (value('agree') !== 'yes') throw new CreatorError('请先阅读并同意创作者协议。')
      await requestCreator(value('displayName'), value('username'), value('bio'), command.invitation)
      revalidatePath('/admin/users')
      return '/creator-onboarding'
    case 'create':
    case 'product': {
      const fields = {
        title: value('title'), description: value('description'), category: value('category'),
        price30: yuanToFen(value('price30')), price365: yuanToFen(value('price365')),
      }
      if (command.type === 'create') {
        const base = await createBase(fields)
        return `/creator-products/${base.id}?done=created`
      }
      const submit = data.get('intent') === 'submit'
      await saveProduct(command.id, fields, submit, command.updatedAt)
      if (submit) revalidatePath('/admin/content-review')
      return `/creator-products/${command.id}?done=${submit ? 'submitted' : 'saved'}`
    }
    case 'sale':
      await setSale(command.id, command.version, command.status)
      revalidatePath('/')
      revalidatePath(`/kb-profile/${command.id}`)
      return `/creator-products/${command.id}?done=${command.status}`
    case 'note': {
      const audience = value('audience')
      if (audience !== 'members' && audience !== 'public') throw new CreatorError('请选择笔记可见性。')
      const publish = data.get('intent') === 'publish'
      const id = await saveNote(command.base, command.id, {
        title: value('title'), summary: value('summary'), body: value('body'),
        position: /^\d+$/.test(value('position')) ? Number(value('position')) : NaN, audience,
      }, publish, command.updatedAt)
      revalidatePath(`/creator-products/${command.base}`)
      if (!publish) return `/kb-note-edit/${id}?done=saved`
      revalidatePath(`/kb-note/${id}`)
      revalidatePath(`/kb-profile/${command.base}`)
      return `/creator-products/${command.base}?done=published#notes`
    }
    case 'withdraw': {
      if (data.get('confirm') !== 'yes') throw new CreatorError('请先确认撤回此笔记。')
      const base = await withdrawNote(command.id, command.updatedAt)
      revalidatePath(`/kb-note/${command.id}`)
      revalidatePath(`/kb-profile/${base}`)
      return `/creator-products/${base}?done=withdrawn#notes`
    }
    default:
      throw new CreatorError('无法识别此操作，请刷新页面。')
  }
}

export async function creatorAction(command: Command, _previous: string, data: FormData) {
  let url: string
  try {
    url = await run(command, data)
  } catch (error) {
    if (error instanceof CreatorError) return error.message
    throw error
  }
  revalidatePath('/creator-dashboard')
  redirect(url)
}
