import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { currentAvatar } from '@/lib/avatar'
import { AvatarForm } from './AvatarForm'
import { AccountNav } from '../AccountNav'
import { DeleteAccount, ProfileForm } from '../../_identity/Forms'
import account from '../account.module.css'
import styles from '../../_identity/identity.module.css'

export const metadata = { title: '个人资料', robots: { index: false } }

export default async function ProfilePage() {
  const user = await requireUser('/account/profile')
  const avatar = await currentAvatar(user.id).catch(() => null)
  const initial = { username: user.username || '', displayName: user.displayName || '', bio: user.bio || '' }
  return (
    <main className={`wrap page ${account.shell} stack`}>
      <header className={account.pageHead}>
        <div>
          <p className={account.kicker}>读者账户</p>
          <h1 id="profile-heading">个人资料</h1>
        </div>
      </header>
      <AccountNav current="profile" />
      <div className={styles.profile}>
        <ProfileForm initial={initial} />
        <aside className={`${styles.side} stack`} aria-label="账户信息">
          <h2>账户信息</h2>
          <AvatarForm initial={avatar} name={initial.displayName || initial.username || '读者'} />
          {user.phone && <p>登录手机号　{user.phone.slice(3, 6)} **** {user.phone.slice(-4)}</p>}
          {user.role === 'creator' ? (
            <>
              <p className="muted">显示名称和简介会出现在创作者主页。修改用户名后，主页地址也会改变。</p>
              {user.username && <Link className="btn secondary" href={`/creator-profile/${user.username}`}>查看创作者主页</Link>}
            </>
          ) : (
            <p className="muted">手机号仅用于账户登录和关联订单，不会出现在公开资料中。</p>
          )}
          {user.role === 'reader' && <DeleteAccount />}
        </aside>
      </div>
    </main>
  )
}
