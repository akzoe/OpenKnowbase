import Image from 'next/image'
import Link from 'next/link'
import { viewer } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { myTerms, percent } from '@/lib/earnings'
import { CreatorForm } from '../CreatorForm'
import styles from '../creator.module.css'

export const metadata = { title: '申请成为创作者' }

export default async function Onboarding() {
  const user = await viewer()
  const terms = user?.role === 'reader' ? await myTerms() : null
  return <div className={styles.onboard}>
    <header className={cn('stack', styles.onboardCopy)}>
      <span className="eyebrow">创作者</span>
      <h1>申请成为创作者</h1>
      <p>整理你的专业笔记，向读者开放一个持续更新的知识库。</p>
    </header>
    <div className={styles.guide}>
      <ol className={styles.steps}>
        <li><strong>提交申请</strong><p>试运营期间由平台邀请。收到邀请后，填写公开资料，提交审核。</p></li>
        <li><strong>创建知识库</strong><p>每篇笔记可选择免费公开，或仅供订阅读者阅读。</p></li>
        <li><strong>定价与开售</strong><p>为 30 天或 365 天订阅定价，商品审核通过后自行开售。</p></li>
      </ol>
      <figure className={styles.onboardFigure}>
        <Image src="/clay/publishing.webp" alt="叠放的书本与铅笔，象征整理并发布知识库"
          width={1200} height={900} unoptimized />
      </figure>
    </div>
    <section className={cn('panel stack', styles.apply)}>
      {!user ? <>
        <h2>查看邀请</h2><p>请登录受邀账户，查看分成约定和申请进度。</p>
        <Link className="btn primary" href="/login?returnTo=/creator-onboarding">登录后申请</Link>
      </> : user.role === 'creator' ? <>
        <h2>你已是创作者</h2><Link className="btn primary" href="/creator-dashboard">进入工作台</Link>
      </> : user.role === 'admin' ? <>
        <h2>管理员账户</h2><Link className="btn primary" href="/admin/users">查看创作者申请</Link>
      </> : !terms ? <>
        <h2>暂未收到邀请</h2>
        <p>试运营期间仅向受邀读者开放。请向平台提供账户编号 #{user.id}，确认邀请后再回来填写资料。</p>
        <Link href="/">返回首页</Link>
      </> : user.creatorRequested ? <>
        <h2>申请已提交</h2><p role="status">正在等待管理员审核。审核通过后，即可从「创作者」进入工作台。</p>
        <Link href="/account/profile">查看账户资料</Link>
      </> : <>
        <h2>填写创作者申请</h2>
        <p className="muted">以下资料均为必填项，通过审核后将展示在创作者主页。</p>
        <p className="notice">邀请 #{terms.id} · 你将获得订单金额的 {percent(terms.bps)}。全额退款时冲回本单收益，渠道手续费由平台承担。</p>
        <CreatorForm command={{ type: 'apply', invitation: terms.id }} label="创作者申请" primary="提交申请">
          <label className="field" htmlFor="displayName">展示名称
            <input name="displayName" id="displayName" defaultValue={user.displayName || ''} maxLength={40} required />
          </label>
          <div className="field">
            <label htmlFor="username">用户名</label>
            <span className="muted" id="handle-hint">{user.username
              ? '已使用账户的用户名，可在账户资料中修改。'
              : '用于主页地址。输入 2 至 30 位字母、数字或下划线，不能全是数字。'}</span>
            <input name="username" id="username" defaultValue={user.username || ''} readOnly={!!user.username}
              aria-describedby="handle-hint" pattern="(?![0-9]+$)[A-Za-z0-9_]{2,30}" title="请使用 2 至 30 位字母、数字或下划线，不能全是数字"
              required autoCapitalize="none" spellCheck={false} />
          </div>
          <label className="field" htmlFor="bio">创作者简介
            <textarea name="bio" id="bio" rows={4} maxLength={300} required defaultValue={user.bio || ''}
              placeholder="介绍你熟悉的领域与计划分享的内容" />
          </label>
          <div className={styles.agreement}>
            <label htmlFor="agree">
              <input type="checkbox" name="agree" id="agree" value="yes" required aria-describedby="creator-agreement" />
              我已阅读并同意
            </label>
            <Link id="creator-agreement" href="/legal/creator" target="_blank">《创作者协议》</Link>
          </div>
        </CreatorForm>
      </>}
    </section>
  </div>
}
