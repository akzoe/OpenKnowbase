import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import LegalPage, { generateMetadata } from '@/app/(frontend)/legal/[section]/page'
import LegalIndex from '@/app/(frontend)/legal/page'
import { legalSections } from '@/app/(frontend)/legal/sections'
import { legalVersion } from '@/app/(frontend)/legal/version'

const pages = {
  terms: '服务条款',
  privacy: '隐私政策',
  cookies: 'Cookie 政策',
  copyright: '版权声明',
  creator: '创作者协议',
  payment: '支付与退款说明',
  contact: '联系我们',
  about: '关于我们',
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
    expect(renderToStaticMarkup(index.props.children[1])).toContain('<h1>服务条款</h1>')
    expect(readFileSync('docs/legal.md', 'utf8')).toContain(legalVersion)
  })

  it.each(Object.entries(pages))('直接打开 /legal/%s 能辨认责任主体、文档状态和当前页', async (id, title) => {
    const html = renderToStaticMarkup(await LegalPage(props(id)))
    const metadata = await generateMetadata(props(id))
    expect(metadata.title).toContain(title)
    expect(html).toContain(`<h1>${title}</h1>`)
    expect(html).toContain('责任主体为 OpenKnowbase')
    const draft = id !== 'about' && id !== 'contact'
    expect(metadata.description?.includes('尚未生效')).toBe(draft)
    expect(html.includes('上线前草案')).toBe(draft)
    expect(html.includes(legalVersion)).toBe(draft)
    expect(html.includes('生效日期待核实')).toBe(draft)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/legal/${id}")(?=[^>]*aria-current="page")`))
    for (const section of Object.keys(pages)) expect(html).toContain(`href="/legal/${section}"`)
    expect(html).toContain('href="/support"')
    expect(html).not.toMatch(/Twilio|短信注册|Stripe Checkout/)
  })

  it('说明投诉、反通知、限制和救济途径', async () => {
    const html = await render('terms')
    expect(html).toContain('举报笔记')
    expect(html).toContain('初步侵权证据')
    expect(html).toContain('转送声明')
    expect(html).toContain('站内申诉不是前提')
  })

  it('披露新身份和支付服务、儿童、跨境及注销后留存', async () => {
    const html = await render('privacy')
    for (const name of ['邮箱验证码', 'Resend', 'Google', 'Apple', 'Cloudflare', 'D1', 'R2', 'Airwallex']) {
      expect(html).toContain(name)
    }
    expect(html.match(/href="https:\/\/[^"]+" rel="noreferrer"/g)).toHaveLength(5)
    expect(html).toContain('知识库名称、金额、币种')
    expect(html).toContain('监护人同意')
    expect(html).toContain('单独同意')
    expect(html).toContain('不构成跨境授权')
    expect(html).toContain('交易、阅读、售后、举报、回复和审计记录仍可能保留')
  })

  it('披露会话、授权和模拟支付凭证的不同期限，区分统计与登录', async () => {
    const html = await render('cookies')
    for (const term of ['2 小时', '10 分钟', '60 秒', '45 秒', '1 天', '模拟支付环境', '1 小时', '400 天',
      'sessionStorage', 'discovery-journey-id', '清除网站数据', '不附带账户 Cookie', '不会删除已提交的统计事件']) {
      expect(html).toContain(term)
    }
    expect(await render('privacy')).toContain('推荐排序')
  })

  it('区分普通举报与版权通知，并提供能使用的站内入口', async () => {
    const copyright = await render('copyright')
    for (const term of ['创作者保有', '侵犯版权', '初步侵权证据', '反通知', '不会自动下架']) {
      expect(copyright).toContain(term)
    }
    const contact = await render('contact')
    for (const href of ['/account/orders', '/support', '/account/profile', '/recover']) {
      expect(contact).toContain(`href="${href}"`)
    }
    expect(contact).toContain('需关联订单或笔记')
    expect(contact).toContain('站外联系方式尚未公布')
    const about = await render('about')
    expect(about).toContain('邀请制')
    expect(about).toContain('href="/#explore"')
    expect(about).toContain('href="/account/library"')
  })

  it('区分版权与许可、分成与实际付款', async () => {
    const html = await render('creator')
    expect(html).toContain('非独占许可')
    expect(html).toContain('四舍五入到分')
    expect(html).toContain('渠道手续费由平台承担')
    expect(html).toContain('后续收益抵扣')
    expect(html).toContain('站外付款')
  })

  it('区分一次订阅、续购、法定退款、工单和撤权', async () => {
    const html = await render('payment')
    expect(html).toContain('人民币（CNY）')
    expect(html).toContain('30 天或 365 天')
    expect(html).toContain('不自动续费')
    expect(html).toContain('续购接在原有效期后')
    expect(html).toContain('七日无理由')
    expect(html).toContain('不表示放弃法定权利')
    expect(html).toContain('提交售后或申诉不会自动退款')
    expect(html).toContain('只收回该笔订单的阅读权')
    expect(html).toContain('其他订单保留原起止时间')
  })
})
