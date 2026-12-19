export type Edit = { file: string; before: string; after: string }
export type Fault = Edit & {
  suite: string
  tag: string
  title?: string
  edits?: Edit[]
  failure: string
  kind: 'historical' | 'reconstruction' | 'control'
  evidence: string
}
