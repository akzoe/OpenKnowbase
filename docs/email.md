# 邮箱注册、登录和找回密码

## 读者怎么用

1. 首次使用时，打开 `/login?mode=register`，输入自己的邮箱。阅读服务条款和隐私政策，勾选同意，获取验证码。填写邮件里的 6 位验证码和 8 至 128 个字符的新密码。成功后回到原结账页、笔记或「我的知识库」。
2. 换设备后，在 `/login` 用原邮箱和密码登录。忘记密码时，在 `/recover` 验证原邮箱并设置新密码。其他设备需重新登录。若自动登录失败，请用新密码登录。
3. 旧手机号账户先点「手机号登录」，用原手机号和密码登录，再到 `/account/profile` 的「绑定邮箱」验证新邮箱。确认绑定后，两种方式都能用原密码登录。账户编号、订单、订阅和阅读记录不变。不要另注册一个账户。已注册的邮箱无法绑定，平台不自动合并账户。

读者与创作者都可绑定邮箱和找回密码。管理员、已停用或已注销账户不能通过这里重设密码。只有旧手机号且忘记密码的用户暂时无法自助找回。需要人工核对账户归属。

用 Google 或 Apple 登录的用户，可通过已验证的账户邮箱设置密码。Apple 隐藏邮箱的用户，需确认转发地址仍能收信。已有邮箱账户请先登录，在个人资料中绑定相同邮箱的第三方登录方式。

读者可在个人资料中输入当前密码，勾选永久注销并确认。还没有密码的读者请先退出，用账户邮箱找回密码。注销清除头像、登录信息、个人资料、所有会话和第三方关联。原账户编号及交易记录保留。再次注册不能访问旧订单。

## 配置 Resend

应用[邮箱迁移](../src/migrations/20261218_010000_email.ts)与[社交登录迁移](../src/migrations/20261218_020000_social.ts)。旧手机号账户无需批量迁移。旧手机验证表不再使用。停用旧服务前按部署流程核对回退版本。

在 Resend 验证发件域名并配置发件地址。生产服务端使用下列变量。关闭 `OKB_LOCAL` 和 `OKB_SANDBOX`，不要使用 `OKB_ENV=local`。

| 变量 | 用途 |
| --- | --- |
| `OKB_SITE_URL` | 与浏览器来源一致的 HTTPS 站点地址 |
| `PAYLOAD_SECRET` | 沿用原站签名密钥，用于 Payload 与验证码摘要 |
| `RESEND_API_KEY` | Resend 发信密钥，限服务端使用 |
| `OKB_EMAIL_FROM` | 已验证域名下的纯邮箱地址，例如 `notify@example.com`，不带显示名 |

[发信服务](../src/packages/verification/lib/delivery.ts)通过 Fetch 调用 [Resend 发信接口](https://resend.com/docs/api-reference/emails/send-email)。邮件包含操作用途、验证码和有效期。超时为 8 秒，不自动重试。接口返回邮件编号只表示受理。上线前还需获得授权，用受控地址验证实际送达、退信、垃圾邮件分类和 Apple 隐藏邮箱转发。核对服务商处理数据的地区、保留期限及限额。

缺少配置、服务异常或无法读写验证记录时，暂停需要邮件验证的操作。已有密码仍可登录。不要记录密钥、请求正文、收件地址、验证码、会话或服务商原始错误。

## 验证和数据

- [注册](../src/app/(frontend)/login/register.ts)、[找回和绑定](../src/packages/identity/actions.ts)共用[邮箱流程](../src/packages/verification/email.ts)。服务端核对来源、同意状态和操作用途。邮箱去掉两端空白并转为小写。所有 `.invalid` 域名和内部别名都不能作为邮箱输入。返回地址仅接受 `safeReturnTo` 允许的站内页面。
- [验证服务](../src/packages/verification/lib/codes.ts)用安全随机数生成 6 位验证码。`email_limits` 与 `email_challenges` 使用带密钥的摘要，不存明文邮箱、来源 IP、验证码或密码。只有本地沙盒展示模拟码。发码回执不说明邮箱是否已注册。
- 线上同一邮箱每 60 秒最多发一次，注册、找回和绑定合计每小时最多 5 次。同一来源每小时最多请求 30 次。来源由 Cloudflare 写入的 `CF-Connecting-IP` 标识，缺失时共用一个计数。限额从首次请求起计算。服务商失败也计数。
- 每个邮箱只保留一个当前验证请求。新验证码生效时，旧验证码失效。每次有效 5 分钟，最多试 5 次。D1 在一条更新中计数并让匹配的验证码立即过期。并发提交只有一次能成功。过期记录在下次发码时清理。
- 注册时，表单和验证码绑定[协议版本](../src/packages/legal/version.ts)。若版本已更换，请刷新并重新确认。Payload 先创建停用的读者。D1 在同一批中写入 `audit_events` 并启用账户。`account.register.email` 记录用户编号、时间和协议版本，审计记录不含邮箱。批处理失败可能留下停用的账户。先核对账户状态和审计记录，再由获授权的运营人员处理，不要自动启用。
- 找回时，发码和改密码前都核对原账户编号、邮箱、角色和状态。Payload 重设密码，清理旧会话、锁定信息和重置记录。绑定时，服务端只允许当前已登录的原手机号账户把内部别名改成未占用的邮箱。注销时，数据库触发器清除关联的验证请求、本地沙盒登记和第三方关联。
- [身份服务](../src/packages/identity/login.ts)用 Payload 处理密码和会话。第三方身份经验证并找到对应账户后，使用 Payload 的 `addSessionToUser`、`getFieldsToSign` 与 `jwtSign` 签发会话。登录前后均核对账户，未保存的会话不写入浏览器。

## 本地沙盒与检查

按[本地运行](../README.md#本地运行)准备可丢弃的副本。仅限 Node 服务，站点地址必须是回环地址。设置 `OKB_LOCAL=1` 与 `OKB_SANDBOX=1`，`OKB_ENV` 留空或设为 `local`。Worker 不开放模拟验证。

- 在 `/login?mode=register` 用新的测试邮箱，例如随机 UUID 加 `@example.com`。点「获取模拟验证码」，从 `#code-hint strong` 读取验证码。填写「验证码」和「新密码」，点「注册并登录」。不发送真实邮件。
- 在空白浏览器会话打开 `/recover`，用同一邮箱验证，最后点「设置新密码并登录」。沙盒按用途分别限频，允许注册后立即找回。仅允许 `email_sandbox_users` 登记的本地注册或绑定账户模拟找回。
- 旧演示号 `13800000099` 在 `/recover?intent=setup` 走[独立演示](../src/packages/verification/sandbox.ts)。此入口仅限本地，不能注册其他手机号。

```sh
pnpm run test:int tests/int/phone.int.spec.ts tests/int/identity.int.spec.ts tests/int/loginAttempts.int.spec.ts
pnpm run test:e2e tests/e2e/phone.e2e.spec.ts tests/e2e/recovery.e2e.spec.ts tests/e2e/buyer-journey.e2e.spec.ts
```

[邮箱测试](../tests/int/phone.int.spec.ts)保留原文件名。用内存 SQLite、非持久 D1、模拟账户和模拟网络响应检查注册审计、限频、过期、并发和原账户绑定。[身份测试](../tests/int/identity.int.spec.ts)检查密码登录、注销及 Payload 签发和撤销会话。[浏览器测试](../tests/e2e/phone.e2e.spec.ts)需先启动已迁移的隔离沙盒。
