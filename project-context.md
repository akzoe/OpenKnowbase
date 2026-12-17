# OpenKnowbase 项目交接

## Large goal

从现有代码重建 OpenKnowbase 的项目文档和维护流程。

## Success condition

新会话从 [AGENTS.md](AGENTS.md) 找到业务约定、实现、验证命令、反例、经验台账和上次记录，能在本地复查，事实不变时无需改文件。确认的新错误进入经验台账并有守护测试，后续改动触发回归时检查会失败。

## Library

- [本地运行](README.md#本地运行)说明依赖、数据和启动方法。[项目偏好](preferences.md)记录用户明确提出的要求。
- [业务规则和代码位置](docs/subsystems.md)按用户操作连接页面、接口、服务、数据和测试。
- [验收与恢复](docs/verification.md)说明如何选检查、处理失败和保存证据。[经验台账](docs/verification.md#经验台账)列出已确认的错误、守护测试和失效条件，[复盘与更新](docs/verification.md#复盘与更新)说明何时补记。新的维护结论放在该文的维护记录中。旧日志只说明当时的结果。

## Tracker

2026-12-18 业务模块现位于 [src/packages](src/packages/README.md)。[扫描与实施记录](docs/deep-modules.md)列出各组入口与验证范围。 `pnpm typecheck` 已包含依赖检查，详见[验收记录](docs/verification.md#2026-12-18-深模块迁移)。

2026-12-18 生产站已发布 `b81c057`，包含[管理员知识库管理](docs/subsystems.md#管理员编辑知识库)、[Hono 接口](docs/api.md#知识库管理)和深模块迁移。D1 已应用 `20261218_060000_kb_sections`。见[生产复查](docs/verification.md#2026-12-18-知识库管理生产发布)。

2026-12-18 生产站已发布 `a10a461`，包含[Hono 全站接口](docs/api.md)和密码可见性图标。通过 `GET /api/v2` 获取路径。原接口继续可用，见[隔离验收和生产复查](docs/verification.md#2026-12-18-hono-全站接口)。

2026-12-17 英文版 `f93f168` 已[发布生产站](docs/verification.md#2026-12-17-英文版生产发布)。未导入示例，发布时生产目录为空。生产邮件、第三方登录和真实支付尚未启用。

2026-12-17 起只做 [Ubuntu 生产前预览](docs/operations.md#生产前预览)，发布到生产 Worker。旧预生产记录仅供追溯，停止使用相关资源和账户。真实商户、发信和第三方登录须另行验收。

2026-12-17 本地已调整知识库详情阅读按钮、首页创作者入口和失效分类提示。见[前台入口与筛选](docs/verification.md#2026-12-17-前台入口与筛选)。未发布。

2026-12-17 本地界面已改用 [Mintlify 设计规范](docs/subsystems.md#共用界面)。主站、运营工作区、Payload 和停用页共用同一套配色。复查[主题和窄屏布局](docs/verification.md#2026-12-17-mintlify-界面)。当前改动未发布。

2026-12-17 旧预生产版本 `93cf76b` 曾用四个合成账户验证登录、角色页面、阅读范围和退出。

2026-12-17 的[全站界面整备](docs/verification.md#2026-12-17-全站界面整备)沿用 Clay 主题。复查[共用界面](docs/subsystems.md#共用界面)时，重点看窄屏导航、危险操作确认和运营表单失败后保留输入。

2026-12-17 邀请制试运营已改用[邮箱验证](docs/email.md)、[Google 和 Apple 登录](docs/social.md)、[Airwallex 支付和补偿](docs/payments.md)、[渠道对账](docs/reconciliation.md)、[创作者分成](docs/earnings.md)、[售后与举报](docs/support.md)和[发布与恢复检查](docs/operations.md)。主线是验证同一读者从注册、购买、换机到退款的完整过程，以及创作者的收入与冲销。先看[资源缺口](docs/launch.md)、[法律草案](docs/legal.md)和[本地检查记录](docs/verification.md#2026-12-17-登录和支付渠道切换)，再按[现场验收](docs/pilot-acceptance.md)核对。预生产已创建独立 Worker、D1 和 R2，公开页面可直接访问。实际商户收退款、邮件送达、第三方授权、完整预生产交易和云端灾备仍待验证。未启用定时补偿、远端告警或生产发布。

历史版本曾在本地接入新读者注册、试读、Stripe 支付、跨设备续读、退款申请与审核。见[订单与授权](docs/subsystems.md#订单与授权)、[收款与退款操作手册](docs/payments.md)和[验收记录](docs/verification.md#2026-12-17-试读购买与审核退款)。真实商户扣款、退款与银行入账未验证。

2026-12-16 的 [Clay 界面改造](docs/verification.md#2026-12-16-clay-界面改造)覆盖主站页面、创作者工作区、运营后台、Payload 和 `/learn`。使用[发现与阅读](docs/subsystems.md#发现与阅读)和[验收入口](docs/verification.md#快速检查)复查搜索焦点、图片和运营表单。

2026-12-16 的 [Ubuntu 快照修复](docs/verification.md#2026-12-16-ubuntu-快照修复)解决通用凭据扫描误报和项目快照缺少文档的问题。当时的 Clay 工作区已通过 Ubuntu Docker 的构建、集成、HTTP 和浏览器检查。

2026-12-16 的[经验台账与自动守护](docs/verification.md#2026-12-16-经验台账与自动守护)由当前会话负责，范围是经验台账、复盘流程和文档守护测试。上次[文档维护](docs/verification.md#2026-12-16-初始化与目录复查)记录了本地初始化、失败恢复和目录行为，[重建维护入口](docs/verification.md#2026-12-16-重建维护入口)保留了会员笔记回归测试的依据。未提供外部任务编号。

接手示例。要改会员笔记时，从入口进入[写入接口](docs/subsystems.md#写入接口)，查看 `createNote` 和 `readNote`。按[会员笔记反例](docs/verification.md#会员笔记反例)找到测试，再对照上次记录。修改前后都检查回执和存储值。

后续改动按影响范围补证据。退回后修改再送审的浏览器流程和两个请求同时发布子站，尚未找到对应的专项测试。现有子站测试覆盖并发编辑，不能直接证明并发发布。

## Local

2026-12-17 全站界面整备基于 `main` 的 `d13596b`，通过 Ubuntu 隔离验收。下次先用 `git status --short --branch` 核实现场。

2026-12-16 接手时，`main` 在 `feab339`，比本地记录的 `origin/main` 多 4 次提交，暂存区为空。

- 当天的界面改造基于 `main` 的 `87fbb3e`。工作区同时包含接手时未提交的「我的知识库」「创作者」术语调整和当天的 Clay 改动。
- 2026-12-16 已运行 `pnpm deploy` 发布 Worker，版本编号 `eab3ee7f-55eb-449d-ad38-be8d559eedfb`。构建只开一个页面数据 worker，避免多个 worker 争用本地 D1，见[部署记录](docs/verification.md#2026-12-16-部署与单-worker-构建)。
- `tmp/` 下还有早先会话留下的 `doc-seed-*` 副本和日志，归属未确认前保留。
- 当天没有启动常驻服务或安排定时任务。复查时使用当前工作区，单独检出 `feab339` 会缺少新路由、新测试和维护测试。
