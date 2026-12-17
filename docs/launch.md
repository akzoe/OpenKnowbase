# 上线资源清单

2026-12-17 已核对当前 Cloudflare 账号下的生产资源，并创建独立预生产环境。

| 状态 | 资源 | 上线前动作 |
| --- | --- | --- |
| 已存在 | 生产 `openknowbase` 的 Worker、D1、R2 | 不重复创建。核对实际域名、版本、绑定、数据库迁移、媒体读回、容量和备份。存在不代表新功能已发布。 |
| 已存在 | [预生产站](https://openknowbase-staging.djs6pmk9pd.workers.dev/)的 Worker、D1、R2 均名为 `openknowbase-staging` | 按[预生产隔离](operations.md#预生产隔离)核对绑定。公开页面可直接访问。只用测试数据。 |
| 待核实 | 两套域名、HTTPS、DNS、访问控制、日志和备份 | 检查自定义域名和回调地址。核对账户、后台和付费阅读权限。核实 D1 恢复窗口、独立备份桶、R2 对象和元数据恢复。 |
| 待核实 | 邮件、Google、Apple、Airwallex | 按下表逐项验证。云资源查询不能证明第三方账户、权限和实际送达。 |
| 待核实 | 常在线的定时器、值班邮箱、独立告警服务 | 先找现有任务主机，检查故障与停跑告警。本站未启用外部调度。 |

先用[已有测试账户](operations.md#预生产测试账户)验证 Airwallex Demo 付款、授权、退款和冲销。可同时验证邮箱注册和找回，再由新读者复测完整流程。Google 和 Apple 分别验收，不阻塞邮箱测试。

回调地址用本环境的 `OKB_SITE_URL` 加下表路径。核对预生产当前承接流量的版本后，只列出绑定名。不要保存或展示原始版本 JSON。名称齐全后仍要实测。

```bash
set -o pipefail
pnpm exec wrangler versions view "${STAGING_VERSION:?}" --name openknowbase-staging --json |
  node -e 'const {resources} = JSON.parse(require("node:fs").readFileSync(0)); for (const b of resources.bindings) console.log(b.name)'
```

## 每个环境分别配置

机密只放在对应环境的机密管理器。测试与生产不得共用数据库、凭据或任务地址。用受控的测试账号验证。

| 用途 | 配置与验收 |
| --- | --- |
| 站点 | `OKB_ENV` 为 `staging` 或 `production`，`OKB_SITE_URL` 为准确的 HTTPS 来源。独立 `PAYLOAD_SECRET`。关闭 `OKB_LOCAL` 和 `OKB_SANDBOX`。 |
| [邮件](email.md) | Resend 发信域名验证，配置 `RESEND_API_KEY`、`OKB_EMAIL_FROM`，核实 SPF、DKIM、退信、验证码送达和费用限制。 |
| [Google 和 Apple](social.md) | Google 的 `OKB_GOOGLE_CLIENT_ID`、`OKB_GOOGLE_CLIENT_SECRET`。Apple 的 `OKB_APPLE_CLIENT_ID`、`OKB_APPLE_TEAM_ID`、`OKB_APPLE_KEY_ID`、`OKB_APPLE_PRIVATE_KEY`。各自登记 `/api/auth/social/google/callback`、`/api/auth/social/apple/callback` 的完整网址。测试拒绝授权、重复登录和 Apple 隐藏邮箱转发。 |
| [Airwallex](payments.md) | 确认商户已开通人民币收款、托管 Checkout Session、退款和查账权限。`AIRWALLEX_ENV` 预生产用 `demo`，生产用 `prod`。分别配 `AIRWALLEX_CLIENT_ID`、`AIRWALLEX_API_KEY`、`AIRWALLEX_ACCOUNT_ID` 和 `AIRWALLEX_WEBHOOK_SECRET`。通知地址为 `/api/payments/airwallex/webhook`。 |
| [账单](reconciliation.md) | `AIRWALLEX_SETTLEMENT_CURRENCIES` 填商户全部主备结算币种，英文逗号分隔。按北京时间已结束的结算日核对，不能从商品币种猜结算币种。核对换汇、跨日与银行实收。 |

切换前暂停旧渠道新单，核完原商户未付订单、到账、通知和在途退款。旧单保留原归属。新版本不会代原渠道退钱。用副本验证迁移和回退，旧版本不能处理新渠道订单。另须核实[法律和经营信息](legal.md)，完成[现场验收](pilot-acceptance.md)。

## 定时补偿和告警

推荐复用常在线主机的 cron 和 [Healthchecks.io 心跳](https://healthchecks.io/docs/signaling_failures/)。只发退出码。业务数据、站点令牌和商户密钥都不交给心跳服务。主机关机或计划任务停跑也能告警。无需新增队列、定时 Worker 或站内告警系统。

1. 在任务主机安装项目依赖，使用固定发布目录。用任务管理器注入 `OKB_ENV`、`OKB_SITE_URL`、与对应 Worker 一致的独立随机 `OKB_RECONCILE_SECRET`（至少 32 字符）和心跳地址 `HC_URL`。任务主机无需商户密钥。不要使用开发机的凭据。
2. 在心跳服务设周期 5 分钟，宽限 5 分钟，绑定值班邮箱。定时器用 `*/5 * * * *`，在项目根目录执行下方 Bash 内容。`reconcile` 会处理实际交易，每轮最多四单。只设一个调度来源，禁止把补偿接口用作存活探针。

```bash
set -eu
result=0
node scripts/ops-release.mjs reconcile || result=$?
curl -fsS --max-time 10 --retry 2 -o /dev/null "${HC_URL:?}/$result"
exit "$result"
```

3. 退出 0 表示本轮无须转人工，仍可能有等候中的订单。1 表示需要人工核查，2 表示任务失败。非零或未收到心跳都要提醒值班人。打开 `/admin/orders` 查异常。连续满批、超时或退款失败时按[异常处理](payments.md#异常处理)检查原单。
4. 独立的可用性监控每分钟读取 `/api/health/ready`，要求 HTTP 200 和 `status=ready`。业务差异用[现有只读检查](operations.md#就绪与业务告警)，另配独立心跳。每天按目标环境和结算日核实成功批次，再处理差异。未运行或读取失败时无法确认账单。
5. 在预生产跑一次成功、一次失败、一次停跑和恢复。记录收到告警和恢复通知的时间。未做送达演练前，按未启用处理。
