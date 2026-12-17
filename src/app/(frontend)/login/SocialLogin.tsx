import Link from 'next/link'
import { cn } from '@/lib/cn'
import { cookies } from 'next/headers'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { viewer } from '@/lib/auth'
import { normalizeEmail, safeReturnTo } from '@/lib/identity'
import { linkedProviders } from '@/lib/social-accounts'
import { feedback, feedbackCookie } from '@/lib/social-http'
import { socialConfig, type Provider } from '@/lib/social-provider'
import styles from '../_identity/identity.module.css'

const providers = ['google', 'apple'] as const
const labels = { google: 'Google', apple: 'Apple' }

async function SocialForm({ returnTo, linked }: { returnTo: string; linked?: Provider[] }) {
  const status = (await cookies()).get(feedbackCookie)?.value
  const message = status && Object.hasOwn(feedback, status) ? feedback[status as keyof typeof feedback] : null
  const available = providers.filter(provider => socialConfig(provider) && !linked?.includes(provider))
  const unavailable = providers.filter(provider => !linked?.includes(provider) && !available.includes(provider))
  const title = linked ? '绑定登录方式' : '其他登录方式'
  return (
    <section className={cn('stack', styles.social)} aria-label={title}>
      <h2>{title}</h2>
      {message && <p role={status === 'linked' ? 'status' : 'alert'}
        className={cn(status === 'linked' ? 'notice' : 'error')}>{message}</p>}
      {linked?.map(provider => <p key={provider}>已绑定 {labels[provider]}</p>)}
      {linked?.includes('apple') && (
        <p className="muted">本站注销后，可按
          <a href="https://support.apple.com/zh-cn/102571" target="_blank" rel="noopener noreferrer">Apple 的说明</a>
          在设备设置里停止授权。
        </p>
      )}
      {unavailable.length > 0 && (
        <p className="muted">{unavailable.map(p => labels[p]).join('、')} 登录尚未配置。</p>
      )}
      {available.length > 0 && (
        <form method="post" action="/api/auth/social/start" className="stack" aria-label={title}>
          <input type="hidden" name="intent" value={linked ? 'link' : 'login'} />
          <input type="hidden" name="legalVersion" value={legalVersion} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <p className="muted">{linked
            ? '请授权与本站账户相同的邮箱。绑定后可用该方式登录。'
            : '首次使用将用已验证的邮箱创建读者账户。未满 14 周岁请勿注册。已有账户请先登录，再到个人资料绑定。'}</p>
          <div className={styles.consent}>
            <input type="checkbox" name="consent" id="social-consent" required aria-describedby="social-policies" />
            <p>
              <label htmlFor="social-consent">我已阅读并同意{linked ? '绑定登录方式' : '登录或注册'}</label>
              <span id="social-policies">所需的
                <Link href="/legal/terms" target="_blank" rel="noopener">《服务条款》</Link>和
                <Link href="/legal/privacy" target="_blank" rel="noopener">《隐私政策》</Link>（{legalVersion}）
              </span>
            </p>
          </div>
          {available.map(provider => (
            <button type="submit" key={provider} className="btn secondary" name="provider" value={provider}>
              {linked ? `绑定 ${labels[provider]}` : `使用 ${labels[provider]} 登录`}
            </button>
          ))}
        </form>
      )}
    </section>
  )
}

export async function SocialLogin({ returnTo }: { returnTo: string }) {
  return <SocialForm returnTo={safeReturnTo(returnTo)} />
}

export async function SocialBindings() {
  const user = await viewer()
  if (!user || user.role === 'admin' || !normalizeEmail(user.email)) return null
  const linked = await linkedProviders(user.id).catch(() => null)
  if (!linked) return <p className="notice">暂时无法读取登录方式，请稍后再试。</p>
  return <SocialForm returnTo="/account/profile" linked={linked} />
}
