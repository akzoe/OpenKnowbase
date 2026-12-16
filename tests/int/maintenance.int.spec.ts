// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const guardFile = 'tests/int/maintenance.int.spec.ts'

function read(relPath: string) {
  return readFileSync(join(root, relPath), 'utf8')
}

function withoutFences(markdown: string) {
  return markdown.replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, '')
}

function section(markdown: string, heading: string) {
  const lines = markdown.split('\n')
  const start = lines.indexOf(heading)
  if (start === -1) return ''
  const level = heading.match(/^#+/)?.[0].length ?? 1
  const collected = [lines[start]]
  let fenced = false
  for (const line of lines.slice(start + 1)) {
    if (/^```/.test(line)) fenced = !fenced
    const next = !fenced && line.match(/^(#+)\s/)
    if (next && next[1].length <= level) break
    collected.push(line)
  }
  return collected.join('\n')
}

function codeBlocks(markdown: string) {
  return [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1])
}

function anchors(markdown: string) {
  return new Set(
    [...withoutFences(markdown).matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((match) =>
      match[1]
        .toLowerCase()
        .replace(/`/g, '')
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .trim()
        .replace(/\s+/g, '-'),
    ),
  )
}

function links(markdown: string) {
  const text = withoutFences(markdown)
  const found: string[] = []
  let index = 0
  while ((index = text.indexOf('](', index)) !== -1) {
    let cursor = index + 2
    let depth = 1
    let destination = ''
    while (cursor < text.length && depth > 0) {
      const char = text[cursor]
      if (char === '\\' && cursor + 1 < text.length) {
        destination += text[cursor + 1]
        cursor += 2
        continue
      }
      if (char === '(') depth++
      if (char === ')') {
        depth--
        if (depth === 0) break
      }
      destination += char
      cursor++
    }
    if (depth !== 0) throw new Error(`unbalanced link near: ${text.slice(index, index + 80)}`)
    found.push(destination.trim())
    index = cursor + 1
  }
  return found
}

function docFiles() {
  const rootDocs = ['AGENTS.md', 'README.md', 'project-context.md', 'preferences.md']
  const docs = readdirSync(join(root, 'docs'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`)
  return [...rootDocs, ...docs]
}

function lessonRows(markdown: string) {
  const body = section(markdown, '## 经验台账')
  const rows = body.split('\n').filter((line) => line.trim().startsWith('|'))
  return rows.slice(2).map((line) =>
    line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim()),
  )
}

describe('maintenance documentation', () => {
  it('resolves local documentation links and anchors', () => {
    const problems: string[] = []
    for (const doc of docFiles()) {
      for (const link of links(read(doc))) {
        if (/^(https?:|mailto:|tel:)/.test(link)) continue
        const [pathPart, anchor] = link.split('#', 2)
        const target = pathPart === '' ? doc : relative(root, resolve(root, dirname(doc), pathPart))
        if (!existsSync(join(root, target))) {
          problems.push(`${doc} -> ${link}: missing ${target}`)
          continue
        }
        if (anchor && target.endsWith('.md') && !anchors(read(target)).has(anchor)) {
          problems.push(`${doc} -> ${link}: missing anchor #${anchor}`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('keeps every lesson guard wired into the quick check', () => {
    const verification = read('docs/verification.md')
    const testCommands = codeBlocks(section(verification, '## 快速检查'))
      .join('\n')
      .split('\n')
      .filter((line) => /pnpm run test:(?:int|e2e)\b/.test(line))
      .join('\n')
    const guardPattern = /`(tests\/[^`]+\.spec\.ts)`「([^」]+)」/g
    const rows = lessonRows(verification)
    const problems: string[] = []
    const ids = new Set<string>()

    if (rows.length === 0) problems.push('经验台账没有条目')
    for (const cells of rows) {
      if (cells.length !== 8) {
        problems.push(`台账列数应为 8，实际 ${cells.length}: ${cells.join(' | ')}`)
        continue
      }
      const [id, date, type, trigger, action, guard, retire, evidence] = cells
      if (!/^L\d+$/.test(id)) problems.push(`编号格式错误: ${id}`)
      if (ids.has(id)) problems.push(`编号重复: ${id}`)
      ids.add(id)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) problems.push(`${id}: 日期格式错误`)
      for (const [label, value] of [['类型', type], ['触发与根因', trigger], ['动作', action], ['守护', guard], ['失效条件', retire], ['证据', evidence]] as const) {
        if (value === '') problems.push(`${id}: 缺少${label}`)
      }
      const matches = [...guard.matchAll(guardPattern)]
      if (matches.length === 0) problems.push(`${id}: 没有列出自动守护用例`)
      for (const [, file, title] of matches) {
        const path = join(root, file)
        if (!existsSync(path)) {
          problems.push(`${id}: 守护文件不存在 ${file}`)
          continue
        }
        const source = readFileSync(path, 'utf8')
        if (!['\'', '"', '`'].some((quote) => source.includes(`${quote}${title}${quote}`))) {
          problems.push(`${id}: ${file} 缺少用例「${title}」`)
        }
        if (!testCommands.includes(file)) {
          problems.push(`${id}: ${file} 未列入快速检查的测试命令`)
        }
      }
    }
    if (!testCommands.includes(guardFile)) problems.push(`${guardFile} 未列入快速检查的测试命令`)
    expect(problems).toEqual([])
  })

  it('keeps the first-run chain and recovery instructions', () => {
    const firstRun = section(read('README.md'), '## 本地运行')
    expect(firstRun).toContain('pnpm migrate && pnpm seed && pnpm dev')
    expect(firstRun).toMatch(/任何一步失败就停下/)
    expect(firstRun).toContain('docs/verification.md#初始化失败')
  })

  it('keeps delivery cleanup and learning loop in the entry', () => {
    const entry = read('AGENTS.md')
    expect(entry).toContain('docs/verification.md#经验台账')
    expect(entry).toContain('docs/verification.md#复盘与更新')
    expect(entry).toMatch(/清理[^。\n]*tmp\//)
  })

  it('checks the stable Ubuntu host alias and key before transferring a snapshot', () => {
    const script = read('scripts/wf-ubuntu.sh')
    expect(script).toContain('hostname wf-ubuntu-node')
    expect(script).toContain('hostkeyalias wf-ubuntu-node')
    expect(script).toContain('hostkeyalgorithms ssh-ed25519')
    expect(script).toContain('StrictHostKeyChecking=yes')
    expect(script.indexOf("remote 'whoami && hostname'")).toBeGreaterThan(script.indexOf('hostkeyalias wf-ubuntu-node'))
    expect(script.indexOf('/usr/bin/scp')).toBeGreaterThan(script.indexOf("remote 'whoami && hostname'"))
  })

  it('keeps the production build on one worker for the local D1 file', () => {
    const config = read('next.config.ts')
    expect(config).toMatch(/experimental:\s*\{[^}]*\bcpus:\s*1\b[^}]*\}/s)
  })
})
