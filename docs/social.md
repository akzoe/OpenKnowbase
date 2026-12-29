# Google 和 Apple 登录

## 用户操作

在 `/login` 阅读并勾选协议，选择 Google 或 Apple。首次授权会用服务商已验证的邮箱创建读者账户。表单显示[协议版本](../src/packages/legal/version.ts)。授权期间如遇换版，请重新阅读并勾选。要设置本站密码，可在 `/recover` 用同一邮箱找回。Apple 用户如选择“隐藏邮件地址”，请保留转发功能，找回时填写个人资料里的中转邮箱。

已有账户请先按原方式登录，在 `/account/profile` 点击“绑定 Google”或“绑定 Apple”。请授权与本站相同的邮箱。只用过手机号的用户先绑定邮箱。邮箱相同也不会自动合并。若 Apple 隐藏的邮箱与本站不同，需改用一致的邮箱。一个账户最多绑定每家服务商的一个身份。管理员不能使用此入口。

## 上线配置

先在隔离环境执行含[社交登录迁移](../src/migrations/20261218_020000_social.ts)的迁移清单。运行服务端需要以下配置。不要把密钥放入客户端变量、仓库或日志。

| 服务 | 服务端配置 | 在服务商登记的回调地址 |
| --- | --- | --- |
| 站点 | `OKB_SITE_URL`，使用实际 HTTPS 域名，和浏览器访问来源一致 | 下方以 `https://site.example` 为例 |
| Google | 网页应用的 `OKB_GOOGLE_CLIENT_ID` 和 `OKB_GOOGLE_CLIENT_SECRET` | `https://site.example/api/auth/social/google/callback` |
| Apple | Services ID 用 `OKB_APPLE_CLIENT_ID`，另配 `OKB_APPLE_TEAM_ID`、`OKB_APPLE_KEY_ID`、`OKB_APPLE_PRIVATE_KEY` | `https://site.example/api/auth/social/apple/callback` |

在 Google 配置授权同意屏幕和测试用户。在 Apple 开通 Sign in with Apple，关联主 App ID 与 Services ID，登记域名和返回地址。使用对应的 `.p8` 私钥，保留 PEM 首尾标记，支持真实换行和 `\n`。另在 Apple 登记邮件转发的发件来源，并验收匿名中转邮箱能收到找回邮件。缺少配置时页面显示尚未配置。仅填入变量无法证明服务商已开通。

## 处理规则

1. [登录和绑定表单](../src/app/(frontend)/login/SocialLogin.tsx)向 `/api/auth/social/start` 提交同源请求。[处理器](../src/packages/social/login.ts)检查协议、当前账户和站内返回路径。`social_flows` 保存浏览器随机值、服务商和 `state` 合成的摘要，以及 `nonce`、返回路径、绑定人和过期时间。十分钟后失效，下一次发起时清理过期记录。同一浏览器以最后一次发起为准。
2. [授权模块](../src/packages/social/lib/provider.ts)请求授权码和邮箱。Google 使用 S256 PKCE。Apple 用 ES256 签发五分钟有效的客户端密钥。两家均以 `form_post` 回调。跨站 POST 不依赖原会话。浏览器以 `Secure`、`HttpOnly`、`SameSite=Lax` 的临时 Cookie 保存授权码和 `state`，最多一分钟。303 跳转到 `/api/auth/social/complete` 后在站内 GET 读取原 Cookie，原子删除并取回对应请求，重查绑定人。网址不含授权码或令牌。
3. 服务端用授权码换取令牌，仅用服务商公布的公钥验证 ID 令牌。检查 RS256 签名、签发方、客户端、签发时间、过期时间、`nonce`、`sub` 和已验证邮箱。拒绝 `.invalid` 地址，忽略回调里的用户资料。不保存服务商访问令牌或刷新令牌。
4. [账户处理](../src/packages/social/accounts.ts)按服务商与 `sub` 的 SHA-256 摘要查找 `social_identities`，邮箱变化不会改绑或覆盖本站邮箱。只有有效的读者或创作者可登录。禁用时拒绝登录。注销时数据库触发器删除绑定和待绑定请求。以后重新勾选协议注册会得到新编号，不恢复原账户。本站注销不会自动撤销服务商侧应用授权。

首次注册时先创建停用的读者账户。在同一次 D1 批处理中写入绑定和 `audit_events`，确认审计存在后才启用本次创建的读者。动作名为 `account.register.google` 或 `account.register.apple`。审计只记用户编号、动作、目标、协议版本和时间，不写邮箱、第三方用户标识或令牌。再次登录或给已有账户绑定时不重复登记注册。

若首次注册中断，先核对停用状态、绑定和审计。绑定或审计失败时，新账户保持停用，请转人工核实。不能凭同邮箱自动启用已有账户、合并账户或改写订单归属。

## 手动停止 Apple 授权

本站不保留可供撤销的 Apple 令牌。注销时先完成本站账户注销和会话清理，不能要求用户先撤销 Apple 授权。需要用中转邮箱找回密码的用户请先完成找回。

1. 在 iPhone 上打开“设置”，点自己的姓名，再点“通过 Apple 登录”。网页用户可登录 [Apple 账户](https://account.apple.com/)，进入“登录和安全”下的“通过 Apple 登录”。
2. 核对应用或开发者名称。若多个应用共享同一开发者账户，停止授权可能同时影响它们。在 iPhone 上选择相应应用或开发者，点“删除”，按提示确认。网页按页面提示停止使用。
3. 核对 Apple 设置中的授权状态。客服不能代用户操作，也无需索取密码、授权码或令牌。仅在 Apple 停止授权不会删除本站账户。本站目前未接入 Apple 撤销通知，不能保证单独在 Apple 停止授权后立即退出本站会话。

详见 [Apple 支持的操作步骤](https://support.apple.com/zh-cn/102571)和[开发者说明 TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)。上线前核对应用适用的令牌撤销及通知要求。

## 验收

执行 `pnpm run test:int tests/int/social.int.spec.ts`。[离线测试](../tests/int/social.int.spec.ts)用临时密钥和内存 SQLite，替代第三方网络请求、浏览器 Cookie、Payload 用户创建和会话签发。覆盖授权、签名与声明校验、错误浏览器、过期和重放、显式绑定、禁用和注销。

真实验收需在获授权的 HTTPS 环境中分别测试两家服务商。用测试账户从结账页开始登录，确认授权后回到原页。在 Safari 和 Chromium 检查首次登录、取消、跨站 POST、同邮箱绑定、换设备重登和邮件找回。确认第二次登录仍使用首次创建的用户编号。检查回调网址和日志不含凭据。测试 Apple 隐藏邮箱时另核对转发投递。

## 官方资料

- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)和[公开配置](https://accounts.google.com/.well-known/openid-configuration)
- [Apple 授权请求](https://developer.apple.com/documentation/signinwithapplerestapi/request-an-authorization-to-the-sign-in-with-apple-server.)、[令牌交换](https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens)、[身份核验](https://developer.apple.com/documentation/signinwithapple/verifying-a-user)和[公开配置](https://appleid.apple.com/.well-known/openid-configuration)
