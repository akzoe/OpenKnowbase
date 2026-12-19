import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

export function withScratch(run: (directory: string) => void) {
  const root = resolve('tmp')
  mkdirSync(root, { recursive: true })
  if (!lstatSync(root).isDirectory()) throw new Error('Expected a real tmp directory')
  const directory = mkdtempSync(resolve(root, 'check-'))
  try {
    run(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
