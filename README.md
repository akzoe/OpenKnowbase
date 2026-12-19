# OpenKnowbase

创作者在知识库里发布笔记。读者可以试读公开内容，也可以按 30 天或 365 天订阅。运营人员审核商品、管理阅读限制和处理退款。本地演示使用模拟付款和模拟找回密码。真实收款和原路退款使用 Airwallex（空中云汇）托管收银台，见[收款与退款操作手册](docs/payments.md)。

试运营采用[创作者邀请和分成](docs/earnings.md)。读者用[邮箱](docs/email.md)注册、登录和找回密码，或用 [Google 和 Apple](docs/social.md) 登录。运营处理[售后与举报](docs/support.md)，并按日[核对渠道账单](docs/reconciliation.md)。启用商业服务前，先核对[云资源和定时任务](docs/launch.md)与[法律草案](docs/legal.md)，再按[试运营验收](docs/pilot-acceptance.md)和[发布与恢复手册](docs/operations.md)确认现场证据。

[全站 HTTP API](docs/api.md) 的方法与路径可从 `GET /api/v2` 获取。

## 本地运行

备齐 Node.js 24.22.3 或同主版本更新版，配 pnpm 11.29.1。其他可用版本看 `package.json` 的 `engines`。

在干净的开发副本根目录用一个终端依次执行。测试数据存本机 `.wrangler`。`export` 的临时值不传到其他终端。`dev:init` 依次迁移、初始化、启动，一步失败即停：

```sh
pnpm install --frozen-lockfile
export OKB_LOCAL=1 OKB_SANDBOX=1 PORT=3000
export OKB_SITE_URL=http://localhost:3000
export PAYLOAD_SECRET="$(openssl rand -hex 32)"
export OKB_SEED_PASSWORD="$(openssl rand -hex 16)"
pnpm dev:init
```

完成标准：`seed` 输出「已核对」和账号、知识库数量后正常退出；[就绪检查](http://localhost:3000/api/health/ready)返回 HTTP 200 和 `ready`。就绪只代表探针通过，数据库仍可能为空。缺 `PAYLOAD_SECRET` 时按[初始化失败](docs/verification.md#初始化失败)处理；503 时按[失败恢复](docs/verification.md#失败恢复)检查。用与 `OKB_SITE_URL` 相同的地址访问，`localhost` 和 `127.0.0.1` 是不同来源。

登录样例账户：[样例账户](scripts/seed-content.ts)使用本次生成的 `OKB_SEED_PASSWORD`，在 `/login?mode=phone` 登录。读者 `13800000003`，创作者 `13800000002`，管理员 `13800000001`。重复运行[初始化脚本](scripts/seed.ts)复用已有账户，保留原测试密码。按 Ctrl+C 停止。

走一遍本地流程：打开[本地首页](http://localhost:3000)试读；在 `/login?mode=register` 用模拟邮箱注册；付款后换一个浏览器会话，到 `/recover` 用原邮箱找回，再从「我的知识库」续读；创作者在工作台看「我的收益」，管理员在「订单管理」审核退款。全程用可丢弃的数据。

## 本地检查

安装依赖后运行 `pnpm check:local`。完整的隔离验收和故障恢复见[验收手册](docs/verification.md)。
