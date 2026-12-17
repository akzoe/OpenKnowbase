# OpenKnowbase

创作者在知识库里发布笔记。读者可以试读公开内容，也可以按 30 天或 365 天订阅。运营人员审核商品、管理阅读限制和处理退款。本地演示使用模拟付款和模拟找回密码。真实收款和原路退款使用 Airwallex（空中云汇）托管收银台，见[收款与退款操作手册](docs/payments.md)。

试运营采用[创作者邀请和分成](docs/earnings.md)。读者用[邮箱](docs/email.md)注册、登录和找回密码，或用 [Google 和 Apple](docs/social.md) 登录。运营处理[售后与举报](docs/support.md)，并按日[核对渠道账单](docs/reconciliation.md)。启用商业服务前，先核对[云资源和定时任务](docs/launch.md)与[法律草案](docs/legal.md)，再按[试运营验收](docs/pilot-acceptance.md)和[预生产与恢复手册](docs/operations.md)确认现场证据。

## 代码怎么分

项目用 TypeScript 编写。Next.js 16 App Router 和 React 19 组成网页。Payload 3 提供内容后台和用户管理。页面、业务接口和后台在同一个应用里。

- [全站 HTTP API](docs/api.md) 使用 Hono，访问 `GET /api/v2` 查看方法和路径。
- [页面与接口](src/app)接收请求。`(frontend)` 放业务页面和部分接口，`(payload)` 放 `/admin` 后台及通用接口，`api` 还包含管理、子站和脚本写入路由。括号内的目录名不进入网址。
- [服务端逻辑](src/lib)判断谁能做什么。部分功能使用 Payload，阅读、订单和子站也直接查询 Cloudflare D1。改字段时要检查两种访问方式。
- [数据配置](src/payload.config.ts)连接 D1 数据库和 R2 文件存储。OpenNext 将应用打包给 Cloudflare Workers。[依赖清单](package.json)和[部署配置](wrangler.jsonc)列出版本与绑定。

## 本地运行

用 Node.js 24.22.3 或同一主版本的更新版本，配合 pnpm 11.29.1。其他可用的 Node.js 版本见 `package.json` 的 `engines`。

首次运行时，在干净的开发副本根目录打开终端。下面的命令会在本机 `.wrangler` 下保存测试数据。请在同一终端依次执行，任何一步失败就停下。`export` 设置的临时值不会自动传到另一个终端。

```sh
pnpm install --frozen-lockfile
export OKB_LOCAL=1 OKB_SANDBOX=1 PORT=3000
export OKB_SITE_URL=http://localhost:3000
export PAYLOAD_SECRET="$(openssl rand -hex 32)"
export OKB_SEED_PASSWORD="$(openssl rand -hex 16)"
pnpm migrate && pnpm seed && pnpm dev
```

`pnpm migrate` 准备数据库结构。`pnpm seed` 输出「已核对」和账号、知识库数量，并正常退出，才算完成样例初始化。就绪检查通过时，数据库也可能还是空的。缺少 `PAYLOAD_SECRET` 时，按[初始化失败](docs/verification.md#初始化失败)处理。

打开 [本地首页](http://localhost:3000)，点进知识库试读。访问 [就绪检查](http://localhost:3000/api/health/ready) 应得到 HTTP 200 和 `ready`。503 时按[失败恢复](docs/verification.md#失败恢复)检查。使用与 `OKB_SITE_URL` 相同的地址，`localhost` 和 `127.0.0.1` 属于不同来源。

首次初始化时，[样例账户](scripts/seed-content.ts)使用本次 `OKB_SEED_PASSWORD`。在 `/login?mode=phone` 使用样例账户。读者手机号为 `13800000003`，创作者为 `13800000002`，管理员为 `13800000001`。重复运行[初始化脚本](scripts/seed.ts)会复用已有账户。保留原测试密码，重新生成的值不会重置旧密码。按 Ctrl+C 停止服务。

本地访问 `/login?mode=register` 体验模拟邮箱注册。付款后打开新浏览器会话，到 `/recover` 用原邮箱找回，再从「我的知识库」续读。创作者在工作台点「我的收益」，管理员从「订单管理」审核退款。全程使用可丢弃的数据。

## 继续维护

从 [AGENTS.md](AGENTS.md) 按任务选择[业务规则](docs/subsystems.md)和[经验台账](docs/verification.md#经验台账)。只想检查现有代码时，安装依赖后可直接运行[快速检查](docs/verification.md#快速检查)，无需启动网站。上次工作和未验证项见[交接记录](project-context.md)。
