const tones = {
  paid: 'success', approved: 'success', active: 'success', creator: 'success', admin: 'success',
  pending: 'warning', requested: 'warning', restricted: 'warning',
  refunded: 'danger', rejected: 'danger', disabled: 'danger', blocked: 'danger',
  cancelled: 'neutral', stopped: 'neutral', withdrawn: 'neutral', draft: 'neutral',
  reader: 'neutral', archived: 'neutral', published: 'info',
} as const

export function statusTone(state: keyof typeof tones) {
  return tones[state]
}
