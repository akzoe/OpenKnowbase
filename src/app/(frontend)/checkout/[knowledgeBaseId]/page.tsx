import { reportTransactionFailure } from '@/lib/transaction-log'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { viewer } from '@/lib/auth'
import { checkoutOffer, createOrder } from '@/lib/commerce'
import { normalizePhone } from '@/lib/identity'
import { redirectToAirwallex } from '../../payment/start'
import { paymentProvider, notePath, paymentUrl } from '../../payment/receipt'
import { localDate, money, OrderFrame, type Query } from '../../payment/flow'
import { SubmitOrder } from '../../payment/SubmitOrder'
import styles from '../../payment/payment.module.css'

export const metadata = { title: '确认订单', robots: { index: false } }

export default async function CheckoutPage({ params, searchParams }: {
  params: Promise<{ knowledgeBaseId: string }>
  searchParams: Promise<Query>
}) {
  const { knowledgeBaseId } = await params
  if (!/^[1-9]\d{0,14}$/.test(knowledgeBaseId)) notFound()
  const baseId = Number(knowledgeBaseId)
  const [query, user, offer] = await Promise.all([searchParams, viewer(), checkoutOffer(baseId)])
  const profile = `/kb-profile/${baseId}`
  const returnTo = notePath(query.returnTo)
  const options = [
    { days: 30, price: offer?.price30 ?? 0 },
    { days: 365, price: offer?.price365 ?? 0 },
  ].filter(({ price }) => Number.isSafeInteger(price) && price > 0)

  const provider = paymentProvider()
  if (!offer || !options.length || !provider || offer.canSell === 0) {
    return (
      <OrderFrame step={0} title="暂时无法订阅">
        <p>{!provider ? '支付服务尚未开放。' : offer?.canSell === 0 ? '创作者尚未确认收款约定，暂时不能订阅。' : '此知识库当前没有可用的订阅选项。'}</p>
        <Link className="btn secondary" href="/">浏览其他知识库</Link>
      </OrderFrame>
    )
  }

  const selected = options.find(({ days }) => String(days) === query.termDays) ?? options[0]
  const buyerId = user?.id ?? null
  const versionId = offer.versionId
  // Next seals these values into this form's action. Only the choice, consent
  // and guest phone are read from browser input. Each distinct form is a new intent.
  const reference = crypto.randomUUID().replaceAll('-', '')
  const current = new URLSearchParams({ termDays: String(selected.days) })
  if (returnTo) current.set('returnTo', returnTo)
  const checkout = `/checkout/${baseId}?${current}`
  const login = `/login?returnTo=${encodeURIComponent(checkout)}`
  const register = `/login?mode=register&returnTo=${encodeURIComponent(checkout)}`
  const airwallex = provider === 'airwallex'

  if (airwallex && !user) {
    return (
      <OrderFrame step={1} title="登录后继续订阅">
        <div className={styles.product}>
          <h2>{offer.title}</h2>
          <p>{options.map(({ days, price }) => `${days} 天 ${money(price)}`).join(' · ')}</p>
        </div>
        <p>还没有账户？请先注册。付款后，换设备登录同一账户也能继续阅读。</p>
        <div className="row">
          <Link className="btn" href={register}>注册</Link>
          <Link className="btn secondary" href={login}>登录</Link>
          <Link prefetch={false} href={returnTo || profile}>返回查看</Link>
        </div>
      </OrderFrame>
    )
  }

  async function submit(data: FormData) {
    'use server'
    if (provider !== paymentProvider()) redirect(checkout)
    if (airwallex && !(await viewer())) redirect(login)
    const term = data.get('termDays')
    const phone = normalizePhone(data.get('phone'))
    if (data.get('consent') !== 'yes' || (term !== '30' && term !== '365')) {
      redirect(`${checkout}&error=terms`)
    }
    if (!buyerId && !phone) redirect(`${checkout}&error=phone`)
    try {
      await createOrder({ reference, baseId, versionId, buyerId, phone, termDays: Number(term), consent: true })
    } catch {
      reportTransactionFailure('create', reference)
      redirect(`${checkout}&error=order`)
    }
    if (airwallex) return redirectToAirwallex(reference, returnTo)
    redirect(paymentUrl('qr', reference, returnTo))
  }

  return (
    <OrderFrame step={1} title="确认订单">
      <div className={styles.product}>
        <h2>{offer.title}</h2>
        <p className="muted">
          {offer.renewAt ? `新期限预计从 ${localDate(offer.renewAt)} 接续。` : '所选期限内可阅读本知识库的会员笔记。'}
          本单一次付费，到期不自动续费。确认收款后开通。可申请全额退款，法定权利不受影响。
        </p>
      </div>
      <form action={submit} className="stack">
        <fieldset className={styles.terms} aria-describedby={query.error === 'terms' ? 'order-error' : undefined}>
          <legend>选择订阅期限（必选）</legend>
          <div className={styles.choices}>
            {options.map(({ days, price }) => (
              <label className={styles.choice} key={days} htmlFor={`term-${days}`}>
                <input type="radio" id={`term-${days}`} name="termDays" value={days}
                  defaultChecked={selected.days === days} required />
                <span>{days} 天</span>
                <strong>{money(price)}</strong>
              </label>
            ))}
          </div>
        </fieldset>
        {user ? (
          <p>订阅账户　{user.phone?.replace(/^\+86(\d{3})\d{4}/, '$1****') || user.displayName || '当前账户'}</p>
        ) : (
          <div className="field">
            <label htmlFor="buyer-phone">手机号（必填）</label>
            <input type="tel" id="buyer-phone" name="phone" autoComplete="tel" inputMode="tel"
              required maxLength={32} placeholder="11 位中国大陆手机号"
              aria-invalid={query.error === 'phone'}
              aria-describedby={query.error === 'phone' ? 'phone-help phone-error' : 'phone-help'} />
            {query.error === 'phone' && (
              <p className="error" role="alert" id="phone-error">请填写 11 位中国大陆手机号。</p>
            )}
            <p className="muted" id="phone-help">
              订阅将关联此号码。游客付款后可在当前浏览器阅读，也可先
              <Link href={login}>登录</Link>或<Link href={register}>注册</Link>。
              预览时用 13800000099 可体验设置密码。
            </p>
          </div>
        )}
        <p className="notice">{airwallex
          ? '提交后将前往 Airwallex 支付。付款成功后，请用此账户登录阅读。'
          : '预览环境仅支持模拟支付，不会实际扣款。'}</p>
        <div className={styles.consent}>
          <input id="consent" type="checkbox" name="consent" value="yes" required
            aria-describedby={query.error === 'terms' ? 'order-error' : undefined} />
          <div>
            <label htmlFor="consent">我已阅读并同意（必选）</label>
            <Link href="/legal/terms" target="_blank">《服务条款》</Link>
            <Link href="/legal/privacy" target="_blank">《隐私政策》</Link>
            <Link href="/legal/payment" target="_blank">《支付与退款说明》</Link>
          </div>
        </div>
        {query.error && query.error !== 'phone' && (
          <p className="error" role="alert" id="order-error">
            {query.error === 'terms' ? '请选择订阅期限并同意相关协议。' : '暂时无法提交订单，请核对订阅信息后重试。'}
          </p>
        )}
        <div className="row">
          <SubmitOrder label={airwallex ? '提交订单并前往 Airwallex 支付' : '提交订单'} />
          <Link className="btn secondary" prefetch={false} href={returnTo || profile}>返回查看</Link>
        </div>
      </form>
    </OrderFrame>
  )
}
