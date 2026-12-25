import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import LegalPage, { generateMetadata } from '@/app/(frontend)/legal/[section]/page'
import LegalIndex from '@/app/(frontend)/legal/page'
import { legalSections } from '@/packages/legal/documents'
import { legalVersion } from '@/packages/legal/version'

const pages = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
  cookies: 'Cookie Policy',
  copyright: 'Copyright',
  creator: 'Creator Agreement',
  payment: 'Payment and Refund Policy',
  contact: 'Contact',
  about: 'About',
}

function props(section: string) {
  return { params: Promise.resolve({ section }) }
}

async function render(section: keyof typeof pages) {
  return renderToStaticMarkup(await LegalPage(props(section)))
}

describe('OpenKnowbase 上线前条款', () => {
  it('保留旧目录的四个锚点目标，无脚本也可阅读服务条款', () => {
    expect(legalSections.map(({ id }) => id)).toEqual(Object.keys(pages))
    const index = LegalIndex()
    expect(index.props.children[0].props.sections).toEqual(Object.keys(pages))
    expect(renderToStaticMarkup(index.props.children[1])).toContain('<h1>Terms of Service</h1>')
    expect(readFileSync('docs/legal.md', 'utf8')).toContain(legalVersion)
  })

  it.each([['privacy', pages.privacy], ['about', pages.about], ['contact', pages.contact]] as const)('直接打开 /legal/%s 能辨认责任主体、文档状态和当前页', async (id, title) => {
    const html = renderToStaticMarkup(await LegalPage(props(id)))
    const metadata = await generateMetadata(props(id))
    expect(html).not.toMatch(/\p{Script=Han}/u)
    expect(metadata.title).toContain(title)
    expect(html).toContain(`<h1>${title}</h1>`)
    expect(html).toContain('OpenKnowbase is responsible for this service')
    const draft = id !== 'about' && id !== 'contact'
    expect(metadata.description?.includes('Not yet in effect')).toBe(draft)
    expect(html.includes('Pre-launch draft')).toBe(draft)
    expect(html.includes(legalVersion)).toBe(draft)
    expect(html.includes('effective date are pending verification')).toBe(draft)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/legal/${id}")(?=[^>]*aria-current="page")`))
    for (const section of Object.keys(pages)) expect(html).toContain(`href="/legal/${section}"`)
    expect(html).toContain('href="/support"')
    expect(html).not.toMatch(/Twilio|SMS registration|Stripe Checkout/)
  })

  it('说明投诉、反通知、限制和救济途径', async () => {
    const html = await render('terms')
    expect(html).toContain('Report note')
    expect(html).toContain('preliminary evidence of infringement')
    expect(html).toContain('forward the statement')
    expect(html).toContain('An internal appeal is optional')
  })

  it('披露新身份和支付服务、儿童、跨境及注销后留存', async () => {
    const html = await render('privacy')
    for (const name of ['emailed code', 'Resend', 'Google', 'Apple', 'Cloudflare', 'D1', 'R2', 'Airwallex']) {
      expect(html).toContain(name)
    }
    expect(html.match(/href="https:\/\/[^"]+" rel="noreferrer"/g)).toHaveLength(5)
    expect(html).toContain('knowledge base name, amount, currency')
    expect(html).toContain('guardian consent')
    expect(html).toContain('separate consent')
    expect(html).toContain('does not authorize international transfers')
    expect(html).toContain('transactions, reading history, support requests, reports, replies and audit records may remain')
  })

  it('披露会话、授权和模拟支付凭证的不同期限，区分统计与登录', async () => {
    const html = await render('cookies')
    for (const term of ['2 hours', '10 minutes', '60 seconds', '45 seconds', '1 day', 'simulated payment environments', '1 hour', '400 days',
      'sessionStorage', 'discovery-journey-id', 'clear site data', 'omit account cookies', 'does not delete submitted events']) {
      expect(html).toContain(term)
    }
    expect(await render('privacy')).toContain('rank recommendations')
  })

  it('区分普通举报与版权通知，并提供能使用的站内入口', async () => {
    const copyright = await render('copyright')
    for (const term of ['Creators retain', 'Copyright infringement', 'preliminary evidence of infringement', 'counter-notices', 'does not automatically remove']) {
      expect(copyright).toContain(term)
    }
    const contact = await render('contact')
    for (const href of ['/account/orders', '/support', '/account/profile', '/recover']) {
      expect(contact).toContain(`href="${href}"`)
    }
    expect(contact).toContain('require an order or note')
    expect(contact).toContain('have yet to be published')
    const about = await render('about')
    expect(about).toContain('invitation only')
    expect(about).toContain('href="/#explore"')
    expect(about).toContain('href="/account/library"')
  })

  it('区分版权与许可、分成与实际付款', async () => {
    const html = await render('creator')
    expect(html).toContain('nonexclusive license')
    expect(html).toContain('rounded to the nearest cent')
    expect(html).toContain('covers processing fees')
    expect(html).toContain('offset against future earnings')
    expect(html).toContain('pays off-site')
  })

  it('区分一次订阅、续购、法定退款、工单和撤权', async () => {
    const html = await render('payment')
    expect(html).toContain('Chinese yuan (CNY)')
    expect(html).toContain('30 or 365 days')
    expect(html).toContain('no automatic renewal')
    expect(html).toContain('Renewals follow the existing term')
    expect(html).toContain('seven-day no-reason')
    expect(html).toContain('does not waive statutory rights')
    expect(html).toContain('Neither support requests nor appeals automatically issue refunds')
    expect(html).toContain('only that order’s reading access ends')
    expect(html).toContain('Other orders keep their original dates')
  })
})
