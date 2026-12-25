// @vitest-environment jsdom
import * as fc from 'fast-check'
import { globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { GET } from '@/app/(frontend)/learn/[[...path]]/route'

const theme = 'public/theme.css'
const frontend = 'src/app/(frontend)/styles.css'
const payload = 'src/app/(payload)/custom.scss'

function stylesheet(file: string) {
  const style = document.createElement('style')
  style.textContent = readFileSync(file, 'utf8')
  document.head.appendChild(style)
  const rules = style.sheet?.cssRules
  style.remove()
  if (!rules) throw new Error(`无法解析 ${file}`)
  return { rules, text: style.textContent }
}

function declarations(rules: CSSRuleList, selector?: string): string[] {
  return Array.from(rules).flatMap(rule => {
    if (rule instanceof CSSLayerBlockRule) return declarations(rule.cssRules, selector)
    if (!(rule instanceof CSSStyleRule) || (selector && rule.selectorText !== selector)) return []
    return Array.from(rule.style).filter(key => key.startsWith('--') && rule.style.getPropertyValue(key).trim())
  })
}

function colorProbe() {
  const path = 'tests/e2e/commerce.e2e.spec.ts'
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
  const styles: string[] = []
  function visit(node: ts.Node) {
    if (ts.isBinaryExpression(node) && ts.isPropertyAccessExpression(node.left)
      && node.left.name.text === 'cssText' && ts.isStringLiteralLike(node.right)) {
      styles.push(node.right.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return styles.join(';')
}

function missing(css: string, available: string[]) {
  const names = new Set(available)
  const references = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\bvar\(\s*(--[\w-]+)/gi)
  return [...new Set(Array.from(references, match => match[1]))].filter(name => !names.has(name))
}

it('主题使用方只引用当前入口提供的变量', async () => {
  const shared = stylesheet(theme)
  const base = declarations(shared.rules, ':root')
  expect(base.length).toBeGreaterThan(0)
  expect(missing(shared.text, base)).toEqual([])

  const main = stylesheet(frontend)
  const admin = stylesheet(payload)
  for (const [file, sheet] of [[frontend, main], [payload, admin]] as const) {
    const imports = Array.from(sheet.rules).filter(rule => rule instanceof CSSImportRule)
    expect(imports.map(rule => resolve(dirname(file), rule.href)), `${file} 应导入 ${theme}`).toContain(resolve(theme))
    expect(missing(sheet.text, [...base, ...declarations(sheet.rules)]), file).toEqual([])
  }

  const app = declarations(main.rules, ':root.okb')
  for (const file of globSync('src/app/**/*.{css,scss}')) {
    if (file === frontend || file === payload) continue
    const { rules, text } = stylesheet(file)
    const inherited = file.startsWith('src/app/(frontend)/') ? app : []
    expect(missing(text, [...base, ...inherited, ...declarations(rules)]), file).toEqual([])
  }

  const html = new DOMParser().parseFromString(await GET(new Request('https://example.com/learn/unknown-page')).text(), 'text/html')
  expect(html.querySelector('link[rel="stylesheet"][href="/theme.css"]')).not.toBeNull()
  const inline = Array.from(html.querySelectorAll('style'), style => style.textContent).join('\n')
  expect(inline).toContain('var(')
  expect(missing(inline, base), '/learn').toEqual([])

  const probe = colorProbe()
  expect(probe).toContain('var(')
  expect(missing(probe, base), '订单颜色探针').toEqual([])
})

it('[L23] removing any referenced theme tokens identifies exactly the broken consumers', async () => {
  const shared = declarations(stylesheet(theme).rules, ':root')
  const probe = colorProbe()
  const payment = stylesheet('src/app/(frontend)/payment/payment.module.css')
  const consumers = [probe, payment.text, stylesheet(frontend).text]
  const references = consumers.map(css => shared.filter(name =>
    css.split('var(').slice(1).some(ref => ref.trimStart().split(/[,)]/, 1)[0] === name),
  ))
  const used = [...new Set(references.flat())]
  await fc.assert(fc.property(fc.subarray(used, { minLength: 1 }), removed => {
    expect(missing(probe, shared), 'unknown checkout probe token').toEqual([])
    expect(references[0]).toEqual(expect.arrayContaining(['--brand-8', '--foreground-primary', '--foreground-invert']))
    const available = shared.filter(name => !removed.includes(name))
    for (const [index, css] of consumers.entries()) {
      const lost = references[index].filter(name => removed.includes(name))
      expect(missing(css, available).filter(name => shared.includes(name)).sort()).toEqual(lost.sort())
    }
  }), { examples: [[references[0]]] })
})
