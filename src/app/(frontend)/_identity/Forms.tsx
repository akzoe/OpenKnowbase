'use client'

import Link from 'next/link'
import { ConfirmSubmit } from '@/app/(frontend)/ConfirmSubmit'
import { cn } from '@/lib/cn'
import { useActionState, useEffect, useRef, useState } from 'react'
import { bindEmail, closeAccount, login, lookupOrders, recover, saveProfile, type AuthState } from '@/lib/auth-actions'
import { beijingTime, price } from '../account/format'
import { legalVersion } from '../legal/version'
import { registerReader } from '../login/register'
import styles from './identity.module.css'

function Feedback({ state, id }: { state: AuthState; id?: string }) {
  const error = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (state.error) error.current?.focus() }, [state])
  if (state.error) {
    return <p id={id} className="error" role="alert" ref={error} tabIndex={-1}>{state.error}</p>
  }
  return state.saved ? <p className="notice" role="status">资料已保存。</p> : null
}

function Phone({ initial = '', locked = false }: { initial?: string; locked?: boolean }) {
  const [phone, setPhone] = useState(initial)
  return (
    <div className="field">
      <label htmlFor="phone">手机号</label>
      <input
        id="phone" name="phone" type="tel" inputMode="tel" autoComplete="username"
        value={phone} readOnly={locked && !!phone} onChange={(event) => setPhone(event.target.value)}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"
        placeholder="输入中国大陆手机号" maxLength={32} required
      />
    </div>
  )
}

function Email({ locked = false }: { locked?: boolean }) {
  const [email, setEmail] = useState('')
  return (
    <div className="field">
      <label htmlFor="email">邮箱</label>
      <input id="email" name="email" type="email" inputMode="email" autoComplete="username"
        value={email} readOnly={locked} onChange={(event) => setEmail(event.target.value)}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"
        placeholder="输入邮箱地址" maxLength={254} required />
    </div>
  )
}

function Password({ setup = false }: { setup?: boolean }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="field">
      <label htmlFor="password">{setup ? '新密码' : '密码'}</label>
      <div className={styles.secret}>
        <input
          type={visible ? 'text' : 'password'} id="password" name="password" required
          minLength={setup ? 8 : undefined} maxLength={setup ? 128 : 512}
          autoComplete={setup ? 'new-password' : 'current-password'} enterKeyHint="go"
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-describedby={setup ? 'password-hint' : undefined}
        />
        <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-controls="password"
          onClick={() => setVisible(!visible)}>
          {visible ? '隐藏' : '显示'}
        </button>
      </div>
      {setup && <small id="password-hint" className="muted">8 至 128 个字符，请勿与其他账户共用密码。</small>}
    </div>
  )
}

function Consent() {
  const [accepted, setAccepted] = useState(false)
  return (
    <div className={styles.consent}>
      <input type="checkbox" name="consent" id="consent" required checked={accepted}
        onChange={(event) => setAccepted(event.target.checked)} aria-describedby="policies" />
      <p>
        <label htmlFor="consent">我已阅读并同意</label>
        <span id="policies">
          <Link href="/legal/terms" target="_blank" rel="noopener">《服务条款》</Link>和
          <Link href="/legal/privacy" target="_blank" rel="noopener">《隐私政策》</Link>
        </span>
      </p>
    </div>
  )
}

export function LoginForm({ returnTo, legacy }: { returnTo: string; legacy: boolean }) {
  const [state, action, pending] = useActionState(login, {})
  return (
    <form className="stack" aria-labelledby="auth-heading" action={action}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {legacy ? <Phone /> : <Email />}
      <Password />
      <Consent />
      <Feedback state={state} />
      <button type="submit" className="btn primary" disabled={pending}>
        {pending ? '登录中…' : '登录'}
      </button>
    </form>
  )
}

export function LookupForm() {
  const [state, action, pending] = useActionState(lookupOrders, {})
  return (
    <>
      <form action={action} className="stack" aria-labelledby="lookup-heading">
        <Phone />
        <Consent />
        <Feedback state={state} />
        <button type="submit" className="btn primary" disabled={pending}>{pending ? '查询中…' : '查询订单'}</button>
      </form>
      {!pending && state.orders && (
        <section className={cn(styles.resultList, 'stack')} aria-live="polite" aria-label="本机订单">
          {state.orders.length === 0 && <p className="notice">本浏览器没有匹配的订单凭证。请确认手机号，或登录后查看全部订单。</p>}
          {state.orders.map((order) => (
            <article className={cn(styles.resultCard, 'stack')} key={order.reference}>
              <h2>{order.title}</h2>
              <p>{order.termDays} 天 · {price(order.amount)} · {order.status === 'paid' ? '已支付' : '待支付'}</p>
              <p className="muted">{beijingTime(order.createdAt)}<br />订单号 <bdi>{order.reference}</bdi></p>
              <Link className="btn secondary" href={`/payment/${order.status === 'paid' ? 'success' : 'qr'}?order=${encodeURIComponent(order.reference)}`}>
                {order.status === 'paid' ? '查看购买内容' : '继续支付'}
              </Link>
            </article>
          ))}
        </section>
      )}
    </>
  )
}

export function VerificationForm({ returnTo, purpose, sandbox, phone = '' }: {
  returnTo: string; purpose: 'register' | 'recover' | 'bind'; sandbox: boolean; phone?: string
}) {
  const binding = purpose === 'bind'
  const register = purpose === 'register'
  const [state, action, pending] = useActionState(binding ? bindEmail : register ? registerReader : recover, {})
  const verifying = !!state.challenge
  const codeInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (state.challenge && !state.error) codeInput.current?.focus()
  }, [state])
  const submit = verifying ? (binding ? '确认绑定' : register ? '注册并登录' : '设置新密码并登录')
    : (sandbox ? '获取模拟验证码' : '获取邮箱验证码')
  return (
    <form className="stack" aria-labelledby={binding ? 'bind-heading' : 'auth-heading'} action={action}
      aria-describedby={state.error ? 'verification-error' : undefined}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {register && <input type="hidden" name="legalVersion" value={legalVersion} />}
      <input type="hidden" name="step" value={verifying ? 'verify' : 'request'} />
      {phone ? <Phone initial={phone} locked={verifying || pending} /> : <Email locked={verifying || pending} />}
      {verifying && (
        <>
          <input type="hidden" name="challenge" value={state.challenge} />
          <p className="notice" role="status" id="code-hint">
            {state.previewCode ? <>模拟验证码 <strong>{state.previewCode}</strong></>
              : sandbox ? '请输入刚才的模拟验证码' : '请输入邮件中的 6 位验证码'}，5 分钟内有效，仅可使用一次。
          </p>
          <div className="field">
            <label htmlFor="code">验证码</label>
            <input ref={codeInput} id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
              aria-describedby="code-hint" pattern="[0-9]{6}" maxLength={6} required />
          </div>
          {!binding && <Password setup />}
        </>
      )}
      {verifying ? <input type="hidden" name="consent" value="on" /> : <Consent />}
      <Feedback state={state} id="verification-error" />
      <button type="submit" className="btn primary" disabled={pending}>
        {pending ? '处理中…' : submit}
      </button>
      {verifying && <button type="submit" name="restart" value="yes" formNoValidate
        className="btn secondary" disabled={pending}>返回修改或重新获取验证码</button>}
    </form>
  )
}

type ProfileFields = { displayName: string; username: string; bio: string }

export function DeleteAccount() {
  const [state, action, pending] = useActionState(closeAccount, {})
  return (
    <details>
      <summary>注销账户<span className="disclosure-icon" aria-hidden="true" /></summary>
      <form className="stack" action={action} aria-label="注销账户">
        <p className="error">注销后将清除个人资料并退出所有设备，无法再访问已订阅的知识库和原有订单。交易记录将按规定保留。此操作无法撤销。</p>
        <p>请用当前密码确认。用 Google 或 Apple 登录且还没有密码的读者，请先退出并用登录邮箱找回密码。</p>
        <Password />
        <div className={styles.consent}>
          <input type="checkbox" name="confirm" id="confirm" required />
          <label htmlFor="confirm">我确认永久注销此账户</label>
        </div>
        <Feedback state={state} />
        <ConfirmSubmit
          title="确认永久注销账户？"
          description="注销后将清除个人资料并退出所有设备，无法再访问已订阅的知识库和原有订单。此操作无法撤销。"
          confirmLabel="确定注销"
          disabled={pending}
          className="btn danger" danger
        >
          {pending ? '正在注销…' : '确认注销账户'}
        </ConfirmSubmit>
      </form>
    </details>
  )
}

export function ProfileForm({ initial }: { initial: ProfileFields }) {
  const [state, action, pending] = useActionState(saveProfile, {})
  const [values, setValues] = useState(initial)
  function field(name: keyof ProfileFields) {
    return {
      name, id: name, value: values[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setValues({ ...values, [name]: event.target.value }),
    }
  }
  return (
    <form action={action} aria-labelledby="profile-heading" className={cn('panel stack', styles.profileForm)}>
      <div className="field">
        <label htmlFor="displayName">显示名称</label>
        <input {...field('displayName')} autoComplete="nickname" maxLength={80} required />
      </div>
      <div className="field">
        <label htmlFor="username">用户名{!initial.username && '（选填）'}</label>
        <input {...field('username')} autoComplete="off" autoCorrect="off" autoCapitalize="none"
          spellCheck={false} minLength={2} maxLength={30} required={Boolean(initial.username)}
          pattern="[A-Za-z0-9_]{2,30}" aria-describedby="username-hint" />
        <small id="username-hint" className="muted">2 至 30 个字符，可使用字母、数字和下划线，不能全为数字。</small>
      </div>
      <div className="field">
        <label htmlFor="bio">个人简介（选填）</label>
        <textarea {...field('bio')} rows={5} maxLength={500} aria-describedby="bio-hint" />
        <small className="muted" id="bio-hint">最多 500 个字符，请勿填写手机号等隐私信息。</small>
      </div>
      <Feedback state={state} />
      <div className="row">
        <button type="submit" className="btn primary" disabled={pending}>{pending ? '保存中…' : '保存资料'}</button>
      </div>
    </form>
  )
}
