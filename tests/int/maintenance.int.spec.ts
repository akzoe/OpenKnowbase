// @vitest-environment node
import * as fc from 'fast-check'
import { spawnSync } from 'node:child_process'
import { withScratch } from '../../scripts/with-scratch'
import { globSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>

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
  const dirs = ['.', 'docs']
  return dirs.flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((name) => name.endsWith('.md'))
      .map((name) => join(dir, name)),
  )
}

function lessonRows(markdown: string) {
  const body = section(markdown, '## 经验台账')
  const rows = body.split('\n').filter((line) => line.trim().startsWith('|'))
  return rows.slice(2).map((line) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim()),
  )
}

function testTitles(file: string, text: string) {
  const titles = new Set<string>()
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const call = node.expression
      const name = ts.isCallExpression(call) ? call.expression.getText() : call.getText()
      if (/^(it|test)(\.each)?$/.test(name) && node.arguments.length >= 2) {
        const title = node.arguments[0]
        if (ts.isStringLiteralLike(title)) titles.add(title.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))
  return titles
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

  it('resolves lesson guards to test declarations in the CI suites', () => {
    const verification = read('docs/verification.md')
    const titles = new Map<string, Set<string>>()
    const ci = read('scripts/wf-check.sh')
      .split('\n')
      .map((line) => line.trim())
    expect(ci).toContain('pnpm test:int')
    expect(ci).toContain('shards=3')
    expect(ci).toContain('run_shard "$i" &')
    expect(ci).toContain('pnpm test:e2e --shard="$1/$shards"')
    const local = scripts['test:local'].split(/\s+/)
    expect(local.slice(0, 3)).toEqual(['pnpm', 'run', 'test:int'])
    expect(local.slice(3)).toEqual([
      '--exclude',
      'tests/int/creator.int.spec.ts',
      '--exclude',
      'tests/int/media.int.spec.ts',
    ])
    expect(scripts['check:local'].split(' && ')).toContain('pnpm run test:local')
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
      for (const [label, value] of [
        ['类型', type],
        ['触发与根因', trigger],
        ['动作', action],
        ['守护', guard],
        ['失效条件', retire],
        ['证据', evidence],
      ] as const) {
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
        if (!titles.has(file)) titles.set(file, testTitles(file, read(file)))
        if (!titles.get(file)?.has(title)) {
          problems.push(`${id}: ${file} 缺少用例「${title}」`)
        }
        if (!/^tests\/(?:int\/.+\.int|e2e\/.+\.e2e)\.spec\.ts$/.test(file)) {
          problems.push(`${id}: ${file} 不在集成或浏览器套件内`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('maps every active incident to a generated check in a runnable suite', () => {
    const active = lessonRows(read('docs/verification.md')).map(([id]) => id)
    const covered = new Set<string>()
    for (const file of globSync(['tests/int/**/*.int.spec.ts', 'tests/e2e/**/*.e2e.spec.ts'], {
      cwd: root,
    })) {
      const code = read(file)
      if (!code.includes('fast-check')) continue
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ['it', 'test'].includes(node.expression.getText())) {
          const [title, callback] = node.arguments
          if (title && ts.isStringLiteralLike(title) && callback) {
            const ids = [...title.text.matchAll(/\[(L\d+)\]/g)]
            if (ids.length) {
              expect(callback.getText(), title.text).toMatch(/fc\.(?:asyncProperty|property)\(/)
              for (const [, id] of ids) covered.add(id)
            }
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true))
    }
    expect(covered).toEqual(new Set(active))
  })

  it('[L4] resolves nested paths and ignores fenced links, headings and fake test declarations', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.constantFrom('api', '(frontend)', '[id]', '(payload)', '嵌套'), {
          minLength: 1,
          maxLength: 6,
        }),
        fc.nat(),
        (parts, id) => {
          const path = parts.join('/') + '.md#note-' + id
          const doc = [
            '# Note ' + id,
            '[target](' + path + ')',
            '```md',
            '# Missing',
            '[bad](old.md)',
            '```',
          ].join('\n')
          expect(links(doc), 'fenced example must not count as a live link').toEqual([path])
          expect(anchors(doc)).toEqual(new Set(['note-' + id]))
          expect(() => links('[bad](' + path)).toThrow(/unbalanced/)
          const title = 'guard ' + id
          const fake = `// it('${title}', fn)\nconst title = '${title}'`
          expect(testTitles('test.ts', fake)).not.toContain(title)
          expect(
            testTitles('test.ts', fake + '\nit(title, fn)\nit(' + JSON.stringify(title) + ', fn)'),
          ).toContain(title)
        },
      ),
    )
  })

  it('[L3] stops startup on migration or seed failure', async () => {
    const firstRun = section(read('README.md'), '## 本地运行')
    expect(codeBlocks(firstRun).join('\n').split('\n')).toContain('pnpm dev:init')
    expect(links(firstRun)).toContain('docs/verification.md#初始化失败')
    const status = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 125 }))
    await fc.assert(
      fc.property(fc.tuple(status, status, status), (codes) => {
        const result = spawnSync(
          '/usr/bin/env',
          [
            '-i',
            'PATH=',
            '/bin/sh',
            '-c',
            `
          pnpm() {
            echo "$1"
            case "$1" in
              migrate) return ${codes[0]} ;;
              seed) return ${codes[1]} ;;
              dev) return ${codes[2]} ;;
              *) return 126 ;;
            esac
          }
          ${scripts['dev:init']}
        `,
          ],
          { encoding: 'utf8' },
        )
        const firstFailure = codes.findIndex((code) => code !== 0)
        expect(result.status).toBe(codes[firstFailure] ?? 0)
        expect(result.stdout.trim().split('\n')).toEqual(
          ['migrate', 'seed', 'dev'].slice(0, firstFailure < 0 ? 3 : firstFailure + 1),
        )
      }),
      { numRuns: 16, examples: [[[1, 0, 0]], [[0, 1, 0]], [[0, 0, 0]]] },
    )
  }, 15000)

  it('[L5] removes only its own scratch directory even on failure', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 64 }), { minLength: 1, maxLength: 6 }),
        fc.boolean(),
        (contents, fail) => {
          let outer = ''
          withScratch((dir) => {
            outer = dir
            contents.forEach((body, i) => writeFileSync(join(dir, String(i)), body))
            let inner = ''
            const work = () =>
              withScratch((child) => {
                inner = child
                contents.forEach((body, i) => writeFileSync(join(child, String(i)), body + '!'))
                if (fail) throw new Error('interrupted')
              })
            if (fail) expect(work).toThrow('interrupted')
            else work()
            expect(inner).not.toBe('')
            expect(existsSync(inner)).toBe(false)
            expect(contents.map((_, i) => readFileSync(join(dir, String(i)), 'utf8'))).toEqual(
              contents,
            )
          })
          expect(existsSync(outer)).toBe(false)
        },
      ),
      { numRuns: 20 },
    )
  }, 20000)

  it('checks the stable Ubuntu host alias and key before transferring a snapshot', () => {
    const script = read('scripts/wf-ubuntu.sh')
    expect(script).toContain('hostname wf-ubuntu-node')
    expect(script).toContain('hostkeyalias wf-ubuntu-node')
    expect(script).toContain('hostkeyalgorithms ssh-ed25519')
    expect(script).toContain('StrictHostKeyChecking=yes')
    expect(script.indexOf("remote 'whoami && hostname'")).toBeGreaterThan(
      script.indexOf('hostkeyalias wf-ubuntu-node'),
    )
    expect(script.indexOf('/usr/bin/scp')).toBeGreaterThan(
      script.indexOf("remote 'whoami && hostname'"),
    )
  })

  it('keeps the production build on one worker for the local D1 file', () => {
    const config = read('next.config.ts')
    expect(config).toMatch(/experimental:\s*\{[^}]*\bcpus:\s*1\b[^}]*\}/s)
  })
})
