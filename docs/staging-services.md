# 预生产服务配置

## 离线清单

在干净终端按[预生产隔离](operations.md#预生产隔离)设置 `OKB_STAGING_SUBDOMAIN`，只填账号的 `workers.dev` 子域标签。关闭本地和沙盒模式。在仓库根目录运行下列命令。

```bash
export OKB_ENV=staging
node scripts/staging-services.mjs generate
```

[脚本](../scripts/staging-services.mjs)按 `openknowbase-staging` 生成 Worker 和调度主机各自的变量名及完整回调地址。脚本不加载 `.env`，不联网，不写配置，不启动任务。

## 检查版本

`check` 从标准输入读取 Wrangler 版本 JSON，只比对 `resources.bindings[].name`。获准查云端后，先核对账号和预生产当前承接流量的版本，将版本号放入 `STAGING_VERSION`。关闭命令回显。原始 JSON 可能含明文配置，直接用管道传入，不落盘、不打印。

```bash
set -o pipefail
pnpm exec wrangler versions view "${STAGING_VERSION:?}" --name openknowbase-staging --json |
  node scripts/staging-services.mjs check
```

`missing` 按服务列出 Worker 缺项。检查退出 0 表示名称齐全，1 表示有缺项，2 表示参数、环境或输入无效。上游命令失败时结果无效。名称无法证明版本归属、值正确、密钥已加密或服务可用。调度主机另查。

## 私密注入和待验项

获得写入授权后，只向预生产目标注入。用受控的机密管理器向 Worker 提供服务端密钥、私钥、令牌和账号标识。禁止复用生产凭据，禁止将值放进命令参数、仓库、客户端变量、日志或工单。注入可能触发发布，先核对发布授权。

- 站点沿用独立的 `PAYLOAD_SECRET`。`OKB_ENV` 用 `staging`，`OKB_SITE_URL` 与清单中的 HTTPS 来源一致，无末尾斜杠。核对独立 D1、R2 和 Worker。
- [Resend](email.md) 使用已验证域名下的纯发件地址和独立发信密钥。待验实际送达、退信和限额。
- [Google 和 Apple](social.md) 分别登记清单中的回调。核对 Google 测试用户、Apple Services ID、域名和 `.p8` 换行。待验授权、取消和隐藏邮箱转发。
- [Airwallex](payments.md) 仅用 Demo 账户，`AIRWALLEX_ENV` 用 `demo`。登记签名通知地址，核对收款、退款和查账权限。[账单](reconciliation.md) 填全部主备结算币种，用英文逗号分隔。待验通知、退款、撤权和对账。
- [补偿](launch.md#定时补偿和告警)使用独立随机密钥，至少 32 个字符。仅 Worker 与预生产调度主机共享。主机另配相同站点和环境，`HC_URL` 仅放主机。`callbacks.reconcile` 会处理订单，禁止用作探针。调度、心跳和告警另行获准后再启用并演练。
