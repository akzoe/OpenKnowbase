import Link from 'next/link'
import { cn } from '@/lib/cn'
import { requireUser } from '@/lib/auth'
import { currentAvatar } from '@/lib/avatar'
import { emailMode } from '@/lib/email-provider'
import { normalizeEmail, phoneEmail } from '@/lib/identity'
import { SocialBindings } from '@/app/(frontend)/login/SocialLogin'
import { AvatarForm } from './AvatarForm'
import { AccountNav } from '../AccountNav'
import { DeleteAccount, ProfileForm, VerificationForm } from '../../_identity/Forms'
import account from '../account.module.css'
import styles from '../../_identity/identity.module.css'

export const metadata = { title: '个人资料', robots: { index: false } }

export default async function ProfilePage() {
  const user = await requireUser('/account/profile')
  const email = normalizeEmail(user.email)
  const mode = emailMode()
  const avatar = await currentAvatar(user.id).catch(() => null)
  const initial = { username: user.username || '', displayName: user.displayName || '', bio: user.bio || '' }
  return (
    <main className={cn('wrap page', account.shell, 'stack')}>
      <header className={account.pageHead}>
        <div>
          <p className={account.kicker}>读者账户</p>
          <h1 id="profile-heading">个人资料</h1>
        </div>
      </header>
      <AccountNav current="profile" />
      <div className={styles.profile}>
        <ProfileForm initial={initial} />
        <aside className={cn(styles.side, 'stack')} aria-label="账户信息">
          <h2>账户信息</h2>
          <AvatarForm initial={avatar} name={initial.displayName || initial.username || '读者'} />
          {user.phone && <p>登录手机号　{user.phone.slice(3, 6)} **** {user.phone.slice(-4)}</p>}
          {email && <p>登录邮箱　<bdi>{email}</bdi></p>}
          {user.role !== 'admin' && user.phone && user.email === phoneEmail(user.phone) && (
            <section className="stack">
              <h2 id="bind-heading">绑定邮箱</h2>
              <p>绑定后可用邮箱和原密码登录或找回密码。原订单和订阅会保留。</p>
              {mode === 'disabled' ? <p className="notice">邮箱验证暂不可用。</p> : (
                <VerificationForm purpose="bind" returnTo="/account/profile" sandbox={mode === 'sandbox'} />
              )}
            </section>
          )}
          {user.role !== 'admin' && <SocialBindings />}
          {user.role === 'creator' ? (
            <>
              <p className="muted">显示名称和简介会出现在创作者主页。修改用户名后，主页地址也会改变。</p>
              {user.username && <Link className="btn secondary" href={`/creator-profile/${user.username}`}>查看创作者主页</Link>}
            </>
          ) : (
            <p className="muted">登录信息不会出现在公开资料中。</p>
          )}
          {user.role === 'reader' && <DeleteAccount />}
        </aside>
      </div>
    </main>
  )
}
