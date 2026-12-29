# 验收与恢复

## 快速检查

完成标准：退出码为 0，并核对实际运行的用例数和跳过项。空跑和跳过不算通过。

1. 安装依赖后运行 `pnpm check:local`。它按[脚本定义](../package.json)依次跑依赖边界与类型检查、`test:local` 和[会员笔记反例](#会员笔记反例)。
2. 单跑或筛选：`pnpm test:local` 只跑本地套件。按台账编号筛性质测试，例如 `pnpm test:int -t '\[L27\]'`。
3. 性质测试：本地用 `pnpm test:properties`，隔离浏览器用 `pnpm test:e2e --grep '\[L[0-9]+\]'`。复现最小反例时，把失败输出的 `seed` 和 `path` 传给对应的 `fc.assert`。
4. 浏览器和媒体流程会写入订单、D1 和 R2。只在已迁移、已初始化的隔离预览运行。交易验收见[收款与退款操作手册](payments.md)。

本地套件按 [Vitest 配置](../vitest.config.mts)自动发现集成和包内测试。台账外的 H1 至 H5 覆盖订单授权、OpenNext 补丁、密码哈希、分成快照和补偿监控。

连续改 TypeScript 时，在同一工作区开一次 `pnpm typecheck:watch`。等首次检查结束。每次保存后确认出现新一轮结果，再看错误数。若没有新结果，请重新运行检查。它在内存里复用类型信息，不写入共享的 `tsconfig.tsbuildinfo`。路由或 Next 配置变更后重启以重新生成类型。结束时按 Ctrl+C。此命令不检查依赖边界，验收仍跑 `pnpm check:local`。

## 扩大检查范围

先定数据来源，再选命令。本地套件用模拟对象、内存 SQLite 或临时绑定，看不到持久化路径。

`test:local` 排除两组持久化测试，只在独立副本运行：

- [创作测试](../tests/int/creator.int.spec.ts)：完整创作流程写入已迁移的 D1，需要 `OKB_LOCAL=1`。未开启时跳过，跳过即未验证。
- [媒体测试](../tests/int/media.int.spec.ts)：按文件名清理探测数据。

按[本地运行](../README.md#本地运行)设好环境，完成迁移和初始化后，在副本运行 `pnpm run test:int`。完成标准：两组均实际运行，跳过项逐个说明。

GitHub Actions 的 `CI / Full CI` 在 PR、推送到 `main` 和手动运行时使用 GitHub 托管的 Ubuntu 24.04。PR 检查合并预览提交。同一 PR 更新后取消过时的运行。依赖准备可以联网，应用容器断网，执行 `bash scripts/wf-check.sh ci`，并核对三张预览图。核对运行对应的提交、用例数和退出码。日志中的 `elapsed_ms` 只计容器内 CI，不含排队、依赖准备及镜像构建。它不检查本机未提交的修改，也不执行 Worker 演练或发布。

需要在提交前做跨页面、数据库或打包验收时，经 [wf-ubuntu.sh](../scripts/wf-ubuntu.sh) 上传白名单快照，含未提交和未跟踪的源码、测试及维护测试读取的 Markdown。动手前核对目标主机、上传范围和授权。保留输出的 `Source SHA-256`、`Ubuntu workspace` 和最终退出码。完成标准：最终退出码为 0，报告与快照摘要对应同一批文件。

- `bash scripts/wf-ubuntu.sh check`：生成类型和后台导入表，迁移并初始化临时数据，跑 `pnpm lint`、`pnpm typecheck`、`pnpm test:int`。
- `bash scripts/wf-ubuntu.sh ci`：在 check 基础上构建并启动 Next.js，等待就绪后跑 [HTTP 检查](../scripts/verify-preview.mjs)和 [Playwright 浏览器测试](../playwright.config.ts)。单独跑 `pnpm test` 时，先启动已初始化的服务，备好 Chromium，让 `PLAYWRIGHT_BASE_URL` 与站点地址一致；运行终端设 `OKB_LOCAL=1`、`OKB_SANDBOX=1` 和初始化时的 `OKB_SEED_PASSWORD`，供[登录步骤](../tests/helpers/login.ts)使用。浏览器测试会改订单等数据，只在隔离预览跑。
- `bash scripts/wf-ubuntu.sh worker`：另走 [Worker 检查](../scripts/wf-worker.sh)。OpenNext 打包后在本地 Worker 查登录、文件、阅读和重启。模拟支付关闭，阅读授权由脚本写入测试库。此命令跳过静态检查和集成套件。

[容器脚本](../scripts/wf-run.sh)准备依赖时可联网，三种模式的应用容器断开外网；具体顺序以[执行脚本](../scripts/wf-check.sh)为准。`pnpm deploy` 先执行[生产准入检查](operations.md#版本准入与回滚)，通过后再迁移远程库并发布应用，[发布脚本](../scripts/release-cloudflare.sh)同样会改远端。日常验收不发布。

## 等待后台检查

给每次检查创建独立目录。检查结束后，先写退出码，再用同目录的 `mv` 发布结果。下面的例子只启动一次本地检查。

```bash
mkdir -p tmp
job=$(mktemp -d tmp/check-job.XXXXXXXX) || exit 1
echo "$job"
( code=0; pnpm check:local >"$job/log" 2>&1 || code=$?
  echo "$code" >"$job/next" && mv "$job/next" "$job/result" ) &
node scripts/wait-for-check.mjs "$job/result" 60
```

最后一行可单独重复，传入原路径。工具读到结果就返回相同的退出码。传 0 秒可立即查状态。提示 `No exit status yet` 并返回 124 时，原任务可能仍在运行，保留目录，别重复启动。若任务自身退出 124，工具会显示 `Check exited with 124`。仍需核对日志里的用例和跳过项。

## 失败恢复

1. 记下首个失败：命令、输入、预期、实际结果、退出码。去掉个人信息和密钥。对比改动前结果，分清环境故障、已有失败和本次引入的错误。完成标准：失败能由一条命令复现，或已确认是环境问题。
2. `/api/health/ready` 返回 503 时，核对当前副本的 D1 绑定、环境和[迁移清单](../src/migrations/index.ts)。[isReady](../src/packages/health/server.ts)只查核心表的部分列，空库完成迁移也能返回 200。完成标准：探针通过之外，评论、子站、样例内容和 R2 各自验证过。
3. 写入超时或中断时，先用订单号、记录编号或子站操作键查结果。查到已保存就核对后续状态；查不到或无法判断时暂停重复提交。迁移中断时核对实际表结构和迁移记录。完成标准：结果确定后才继续，保留原数据，优先在隔离副本复现。

### 初始化失败

迁移输出 `Done.` 只说明迁移命令结束。[初始化脚本](../scripts/seed.ts)从自己的进程环境读取三个值，在连数据库前依次检查。逐项补齐：

1. `OKB_LOCAL` 为 `1`，且当前目录是要写入的本地开发副本。
2. `PAYLOAD_SECRET` 非空。提示缺少时在运行 `pnpm seed` 的同一终端导出。首次初始化用[本地运行](../README.md#本地运行)里的生成命令；已有环境用原来的值。
3. `OKB_SEED_PASSWORD` 去掉两端空白后至少 12 个字符。已有样例账号用原密码。两个值都不写进日志。

完成标准：迁移已成功且只失败在这三项时，补齐后运行 `pnpm seed && pnpm dev`。报错涉及已有账号、草稿或审核版本时，先核对已有数据并保留原副本，换新副本重新走首次初始化。

## 登录修复

触发：改动登录失败处理，或升级 Payload。先看这一节的护栏再动手。

1. 看清根因：用 `git show 2e042e1` 看 2026-12-14 的原改动。整行写回旧数据会覆盖数据库刚更新的失败次数和锁定时间；[补丁](../patches/payload@3.96.0.patch)只让清理步骤写 `sessions` 和 `updatedAt`。
2. 跑护栏：升级时核对 [pnpm 补丁登记](../pnpm-workspace.yaml)，装好依赖后运行 `pnpm run test:int tests/int/loginAttempts.int.spec.ts`。完成标准：[三个用例](../tests/int/loginAttempts.int.spec.ts)用内存数据模拟并发和单次失败，锁定状态、会话和写入字段都对。
3. 移除补丁前置条件：上游提供同等修复时，在隔离副本验证去掉补丁后用例仍通过，再决定。这里没有重放线上流量。

## 单组守护调试

用 `pnpm prove:guards --suite hono` 只调试一组。组名来自 `tests/int/<组名>.int.spec.ts`，可选组见[故障清单](../scripts/prove-guards.ts)。工具先跑整组，再逐一注入本组故障，恢复后重跑整组。未知组名会失败。全量验收仍用 `pnpm prove:guards`。

## 会员笔记反例

触发：改写入接口，或判断只看回执。原理：`POST /api/v1/write` 的回执来自请求，保存的阅读范围来自写入数据。只看成功回执会漏掉把会员笔记存成公开笔记。详见[写入接口](api.md#子站与脚本)。

1. 跑写入测试：[写入测试](../tests/int/write-api.int.spec.ts)中的对应案例调用真实 `POST`。完成标准：正常、受限、无生效版本三种状态都返回 201，`visibility` 依次为 `members`、`restricted`、`unpublished`；按返回编号查内存表，三次都保留 `members`、指定公开摘要和 `published`。测试替代了 Payload 存储调用；实际阅读判断另见[阅读测试](../tests/int/access.int.spec.ts)。
2. 跑故障注入：`pnpm prove:write` 在临时副本先跑原测试，再只改[写入实现](../src/packages/ingest/server.ts)的存储值。完成标准：只有目标用例因公开范围失败，恢复后全绿。副本不含 Markdown。

## 经验台账

只记已确认的错误复现、检查缺口和流程缺口。能由 lint 或类型直接检出的错误改规则，不补记。

补记的顺序是守护在先、台账在后：

1. 查重。按触发场景和根因找已有编号。同一根因不再新开编号。
2. 写守护用例。用例进 CI 套件（`tests/int` 或 `tests/e2e`）。标题带 `[L编号]` 的用例必须使用 fast-check：维护测试要求每个在册编号都有对应的性质测试。
3. 填台账行。八列齐全：编号、日期、类型、触发与根因、动作、守护、失效条件、证据。守护列引用真实用例，格式为文件路径加完整标题。新编号取最大编号加一，不复用退役编号。
4. 跑维护测试确认：`pnpm run test:int tests/int/maintenance.int.spec.ts`。完成标准：台账行全部通过校验，守护用例在[快速检查](#快速检查)中实际运行。

退役：失效条件成立时迁移守护用例并更新本行，或整行移除。历史处理见[维护记录](#维护记录)。

| 编号 | 日期 | 类型 | 触发与根因 | 动作 | 守护 | 失效条件 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L1 | 2026-12-14 | 事故 | 并发登录失败清理会话时写回整行用户快照，覆盖新写入的失败次数和锁定时间。 | 保留[载荷补丁](../patches/payload@3.96.0.patch)，只写 `sessions` 和 `updatedAt`。 | `tests/int/loginAttempts.int.spec.ts`「keeps the lock when two stale failures cross the threshold together」 | 上游提供同等修复，隔离验证去掉补丁仍通过后移除补丁。 | [登录修复](#登录修复) |
| L2 | 2026-12-16 | 检查缺口 | 写入测试只核对成功回执，没核对保存的阅读范围；回执和存储值来源不同。 | 补会员笔记测试，同时核对回执和数据库记录。 | `tests/int/write-api.int.spec.ts`「preserves the members audience in storage and reports the current base visibility」 | 写入接口或字段模型被替换时，迁移守护用例并更新本行。 | [会员笔记反例](#会员笔记反例) |
| L3 | 2026-12-16 | 流程缺口 | `pnpm migrate` 输出 `Done.` 不代表初始化完成；`pnpm seed` 缺少环境变量时退出 1。 | 用 `pnpm dev:init` 串联三步并模拟失败；补充[初始化失败](#初始化失败)步骤。 | `tests/int/maintenance.int.spec.ts`「[L3] stops startup on migration or seed failure」 | 改动首次运行命令或初始化脚本后，同步说明和用例。 | [初始化失败](#初始化失败) |
| L4 | 2026-12-16 | 检查缺口 | 删除旧路由和文档后，人工检查链接和测试名容易漏。 | 用维护测试检查本地链接、锚点和台账里的守护引用，并列入快速检查。 | `tests/int/maintenance.int.spec.ts`「resolves local documentation links and anchors」 | 文档改用其他格式或生成器时，替换检查入口。 | [本次记录](#2026-12-16-经验台账与自动守护) |
| L5 | 2026-12-16 | 交付遗漏 | 上一轮在 `tmp/` 创建验证副本和日志后未清理，偏好已要求交付前清理。 | [临时副本](../scripts/with-scratch.ts)退出时清理自身，手工文件另核对。 | `tests/int/maintenance.int.spec.ts`「[L5] removes only its own scratch directory even on failure」 | 更换工作流程或入口文件时保留等效检查。 | [本次记录](#2026-12-16-经验台账与自动守护) |
| L6 | 2026-12-16 | 构建事故 | `pnpm deploy` 的 Next.js 构建收集页面数据时默认开 9 个 worker，多个 workerd 同时打开本地 D1 文件，报 `SQLITE_BUSY`，应用未上传。 | 在 [Next.js 配置](../next.config.ts)把 `experimental.cpus` 设为 1，让构建只开一个页面数据 worker。 | `tests/int/maintenance.int.spec.ts`「keeps the production build on one worker for the local D1 file」 | 构建不再在页面数据阶段访问共享的本地 D1 文件时移除。 | [部署记录](#2026-12-16-部署与单-worker-构建) |
| L7 | 2026-12-16 | 无障碍回归 | 运营操作用 CSS 文本画展开符号，符号进入表单的可访问名称。把符号改为隐藏的文本节点后，精确文字匹配仍会包含它。 | 保留原生展开控件，用空元素绘制装饰图标，避免改变标题文字和表单名称。 | `tests/e2e/governance.e2e.spec.ts`「强制停售保留已购阅读权，解除停售后由创作者开售，阅读限制可独立恢复」 | 替换运营操作控件时，在新入口保留展开与表单名称检查。 | [浏览器检查](#快速检查) |
| L8 | 2026-12-16 | 验收输入缺口 | Ubuntu 项目快照遗漏维护测试读取的 Markdown。 | 在项目上传清单中加入根文档和维护文档。 | `tests/int/maintenance.int.spec.ts`「resolves local documentation links and anchors」 | 文档测试迁移后，按其实际输入调整快照清单。 | [Ubuntu 快照修复](#2026-12-16-ubuntu-快照修复) |
| L9 | 2026-12-17 | 检查缺口 | 原退款测试覆盖成功和重复操作，未验证撤权写入失败时会不会留下已退款的订单。 | 在隔离 D1 中让撤权失败，检查原授权仍有效、退款停在处理中，再恢复并对账。 | `tests/int/commerce.int.spec.ts`「rolls back failed revocation and blocks a stale direct refund during review」 | 退款不再和授权共用数据库事务时，用等效的中断恢复测试替换。 | [本次验收](#2026-12-17-试读购买与审核退款) |
| L10 | 2026-12-17 | 交易漏报 | 异步失败后人工查单仍未付，旧逻辑清除异常，未满 30 分钟的订单从队列消失。 | 未确认终态时保留问题和人工核对入口，停止自动重试。最终确认已付后只授权一次。 | `tests/int/pilot-acceptance.int.spec.ts`「keeps an asynchronous failure visible until a final channel result is known」 | 渠道状态模型或队列替换时带入失败、迟到通知和人工查单测试。 | [试运营验收](pilot-acceptance.md) |
| L11 | 2026-12-17 | 结算误报 | D1 把触发器追加的审计也计入写入数。邀请和结算成功时返回 2，原判断只接受 1。内存 SQLite 没有暴露差异。 | 单目标写入按变更数大于零判断。用完整迁移和一次性 D1 验证并发登记只能成功一次。 | `tests/int/earnings.int.spec.ts`「拦截测试环境、退款中、重复凭证、并发登记及过期余额」 | 更换驱动或审计方式时保留写入结果和重复操作检查。 | [邀请制试运营](#2026-12-17-邀请制试运营) |
| L12 | 2026-12-17 | 测试不稳定 | 切换注册和找回页面时，旧表单也有手机号输入框。填错表单会等不到验证码。进入验证码步骤后，同意框已隐藏。 | 统一使用[验证步骤](../tests/helpers/login.ts)，先等发送按钮，再在对应表单填邮箱。只在请求时勾选。 | `tests/e2e/phone.e2e.spec.ts`「新读者模拟邮箱验证后换机找回原账户，旧设备须用新密码登录」 | 验证流程变化时更新两个浏览器用例共用的步骤。 | [邀请制试运营](#2026-12-17-邀请制试运营) |
| L13 | 2026-12-17 | 验收中断 | 验收脚本固定局域网地址。主机切换稳定别名后，脚本在传输前退出。 | 按当前环境核对主机别名、密钥算法和远端身份。 | `tests/int/maintenance.int.spec.ts`「checks the stable Ubuntu host alias and key before transferring a snapshot」 | 执行主机或传输方式变化时复查。 | [渠道切换](#2026-12-17-登录和支付渠道切换) |
| L14 | 2026-12-17 | 预览中断 | 浏览器测试读者订单时本地 SQLite 报锁冲突。多个路由包可重复初始化同一个库的代理。 | 在 Node 进程内共享本地 Wrangler 代理。远程迁移与原生 Worker 单独取绑定。 | `tests/int/media.int.spec.ts`「shares local D1 and R2 when separate bundles load the Payload configuration」 | 替换本地存储时用隔离订单验证跨路由读写。 | [渠道切换](#2026-12-17-登录和支付渠道切换) |
| L15 | 2026-12-17 | 浏览器测试中断 | 用 Playwright 的 `browser.newPage()` 创建管理页后，再打开同一登录状态的第二个页面会失败。 | 用 `browser.newContext()` 创建独立的管理员环境，在其中打开两个页面，结束后关闭整个环境。 | `tests/e2e/admin.e2e.spec.ts`「新读者收到指定分成邀请后申请，管理员审核后才能看自己的收益」 | 更换浏览器测试框架或账户初始化方式时复查。 | [界面整备](#2026-12-17-全站界面整备) |
| L16 | 2026-12-17 | 窄屏排版 | 320 像素时，后台等宽导航使“售后与举报”末字独占一行。英文前台的登录按钮也曾单独换行。只检查整页宽度和导航高度会漏报。 | 按标签长度分配空间，逐项检查文字行数和导航总行数。英文前台另检查首尾入口是否同排。 | `tests/e2e/layout.e2e.spec.ts`「管理后台七个入口在手机和桌面都能完整显示」和 `tests/e2e/layout.e2e.spec.ts`「首页首屏显示阅读与订阅条件，页脚可直接进入法律与帮助」 | 更改导航名称、数量或断点时复查。 | [窄屏截图复查](#2026-12-17-全站界面整备)和[英文导航](#2026-12-17-英文前台) |
| L17 | 2026-12-17 | 发现计数 | 301 个匹配项在第 50 页误称“共 300 个”。分页上限隐藏了加载入口。 | 单独判断是否还有未展示的结果。 | `tests/int/discovery.int.spec.ts`「counts displayed cards for $size bases with $query」 | 更改分页或结果统计时复查。 | [目录和订单修正](#2026-12-17-目录和订单修正) |
| L18 | 2026-12-17 | 订单配色 | 订单主按钮使用全站强调色，和进度条当前步骤同色。 | 订单操作复用默认按钮，检查颜色和类名。 | `tests/int/payment-pages.int.spec.ts`「keeps payment as the main action while the order is pending」 | 更改按钮或订单进度条时复查。 | [目录和订单修正](#2026-12-17-目录和订单修正) |
| L21 | 2026-12-17 | 支付误报 | 单看开始时间会误报仍在正常核对的支付，也会漏掉不足 30 分钟但补偿已停的订单。 | 对照会话号和补偿计划，停滞的待付单进后台。 | `tests/int/pilot-acceptance.int.spec.ts`「distinguishes a scheduled checkout from a stalled or untracked payment」 | 调整核对队列或补偿时复查。 | [交易队列](#2026-12-17-交易队列) |
| L22 | 2026-12-17 | 窄屏排版 | Payload 编辑页的长标题撑开两层导航容器。320 像素宽的页面变成 347 像素，账户入口移出屏幕。 | 允许两层容器收缩。等长标题出现后检查页面宽度和账户入口。 | `tests/e2e/layout.e2e.spec.ts`「Payload 编辑页的长标题不会把账户入口挤出手机屏幕」 | 更换后台导航或用户标题字段时复查。 | [界面复查](#2026-12-17-mintlify-界面) |
| L23 | 2026-12-17 | 主题契约 | 删除变量后，订单测试的内嵌 CSS 仍读取旧名称。浏览器可能返回透明背景或继承的文字颜色。 | 对照共享基础声明和入口可用的变量，检查样式、停用页和订单颜色探针。 | `tests/int/theme.int.spec.ts`「主题使用方只引用当前入口提供的变量」 | 改用动态主题、拆分样式入口或替换颜色探针时更新。 | [主题检查](#2026-12-17-mintlify-界面) |
| L24 | 2026-12-17 | 阅读入口 | 详情页对指定笔记和默认首篇都显示「继续阅读」。 | 由本库目录的匹配结果决定文字，同时核对链接。 | `tests/int/access.int.spec.ts`「仅指定本库目录中的笔记时显示继续阅读」 | 详情改为直接查询历史时复查。 | [前台入口复查](#2026-12-17-前台入口与筛选) |
| L25 | 2026-12-17 | 角色入口 | 首页固定显示申请按钮，已通过审核的创作者也会收到申请邀请。 | 首页正文按角色选择工作台或申请入口。 | `tests/int/discovery.int.spec.ts`「创作者在有结果、筛选无结果和空目录时均可进入工作台」 | 角色或工作台入口调整时复查。 | [前台入口复查](#2026-12-17-前台入口与筛选) |
| L26 | 2026-12-17 | 筛选提示 | 失效的分类链接与仅关键词无结果共用提示，搜索框为空也建议缩短关键词。 | 区分未传分类和分类不可用。 | `tests/int/discovery.int.spec.ts`「分类不可用时提示清除筛选，不建议缩短关键词」 | 分类失效后改为自动回退时复查。 | [前台入口复查](#2026-12-17-前台入口与筛选) |
| L27 | 2026-12-18 | 目录翻页 | 新增栏目时只改了反向查询，跨栏翻页会把同一篇显示为上、下一篇。 | 两个方向共用排序键和查询，回归覆盖跨栏边界、未分栏和购买入口。 | `tests/int/access.int.spec.ts`「按栏目顺序翻页，未分栏排在末尾，目录不含正文」 | 修改目录排序或改用独立阅读序列时复查。 | 管理员编辑知识库 |
| L28 | 2026-12-18 | 表单标签 | 回填笔记时，包裹文本域的标签连带初始正文，浏览器测试按完整标签定位失败。 | 分开标签与文本域并用编号关联，同时验证空表单输入与回填后的标签和值。 | `tests/e2e/admin-kbs.e2e.spec.ts`「管理员在窄屏新建知识库，编辑栏目和笔记，再移入回收站并恢复」 | 更换富文本编辑控件时按新控件语义复查。 | 管理员编辑知识库 |
| L29 | 2026-12-18 | 回收站 | 列表沿用旧版固定为零的归档计数，只按生效版本和限制判断公开状态，导致删除后仍计作公开。 | 行状态、筛选和统计共用归档判断。测试对比删除前、删除后及恢复后的列表。 | `tests/int/admin-kbs.int.spec.ts`「回收站计数和公开筛选随删除与恢复同步变化」 | 归档状态或列表统计规则改变时复查。 | [知识库管理](api.md#知识库管理) |
| L30 | 2026-12-18 | 登录回跳 | 管理页新增知识库详情和新建路由，登录目标清单遗漏两者，认证后返回书架。 | 对新建、正整数编号和选项卡保留站内回跳。拒绝零、超过 15 位的编号、额外路径和外站。 | `tests/int/identity.int.spec.ts`「retains the purchase or reading target and falls back for other destinations」、`tests/int/domain-probes.int.spec.ts`「admin numeric boundaries」 | 管理页路径或回跳策略改变时复查。 | [登录目标](../src/packages/identity/addresses.ts) |
| L31 | 2026-12-18 | 接口漏检 | 只测内部路由，Next 缺少方法导出仍通过。 | 对照实际 HTTP 入口与接口目录。 | `tests/int/hono.int.spec.ts`「lists live method/path pairs once and serves the same legal version as registration」 | 路由注册方式改变时替换。 | [反例](#2026-12-18-维护指令审计) |
| L32 | 2026-12-18 | 业务漏检 | 默认首篇、加载失败、跨期冲销、重复对账的旧断言漏过错误。 | 分别核对目标、重试参数、结算余额和原始流水。 | `tests/int/access.int.spec.ts`「仅指定本库目录中的笔记时显示继续阅读」、`tests/int/discovery.int.spec.ts`「区分空目录和加载失败，重试保留原筛选条件」、`tests/int/earnings.int.spec.ts`「按分四舍五入，结算后退款由后续销售抵扣，余额转正后才能再次结算」、`tests/int/reconciliation.int.spec.ts`「keeps repeat runs separate, closes an actual discrepancy once and preserves the original snapshot」 | 阅读、筛选或账务规则变更时逐项复核。 | [反例](#2026-12-18-维护指令审计) |

L19、L20 随一次性预生产导入工具退役。保留提交 `93cf76b` 的本地仓库可用 `pnpm test:history` 在内存中复查[历史性质](../tests/history/staging.int.spec.ts)。远程开发代理曾挂起，文件导入进度也曾干扰 JSON 解析。保留[原始记录](#2026-12-17-预生产账户)。重建环境按[恢复流程](operations.md#恢复到空资源)核对。若再引入导入工具，复测批内空库检查、失败回滚和写入后的独立查询。

## 维护记录

每次维护的结论写在这里：带日期、范围、测试输入和结果。已确认的错误同时进[经验台账](#经验台账)，本节只链接编号，不复述台账内容。

### 2026-12-18 维护指令审计

基于 `bc749e8` 的工作区，含接手前已改的发布证据脚本和运维测试。清点 23 份 Markdown，未发现仓库技能或 Cursor 规则。保留用户偏好、授权、历史证据、外部验收与恢复说明。旧指引与设计记录可从该提交读取。登录模型已是可执行规格，本次未跑 TLC。

- 架构隔离样例覆盖 7 条规则的 8 处违规。无 Markdown 的副本 3 项通过，分别关闭类型依赖分析或增加通配导出，各失败 1 项，恢复后通过。
- 删除 Next 的 PATCH 导出，旧接口测试 16 项仍通过，新测试失败 5 项，恢复后 71 项通过。将显式首篇当默认、重试丢筛选、退款后忽略既往结算、对账改流水时间，旧测试 86 项仍通过，新测试失败 4 项，恢复后 88 项通过。
- 将告警解除放宽到任一零值、允许 31 字符与 5 单，监控测试失败 8 项，恢复后 12 项通过。旧会员反例只复制路由，迁移后实现已在 ingest 包，现由 `pnpm prove:write` 核对。
- `pnpm prove:guards` 在无 Markdown 的隔离副本中通过 189 项，逐一注入 12 个错误均触发目标断言，恢复后同一批 189 项通过。匿名评测 9 份补丁都漏掉 16 位编号，回归探针见[目录与回跳测试](../tests/int/domain-probes.int.spec.ts)。

### 2026-12-19 文档收口与守护测试生产发布

按[生产发布流程](operations.md#版本准入与回滚)上线 `07c68db`，含文档收口、守护测试扩充、指令消融记录和构建配置调整，无产品代码改动。

- Ubuntu `ci` 快照 `1e9fe2dd978476a19d3c5db2a7483c33b083145d3dd3c2f26e8d9d3255c9a163`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.QF3ohPlz`；`worker` 快照 `6d24f1239dc05c20a5373ffa01a403f45d2123f3a5179674e87b14af8ad4a164`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.pHbg7eD3`。527 项集成测试、135 次 HTTP 检查和 36 条 Chromium 流程通过，Worker 登录、媒体、阅读撤权和重启检查通过；ESLint 保留 4 条既有警告。
- 本机恢复演练通过。生产 D1 两次导出一致（`0a02d4b01d3c683940c74fe77015ab942ec97894e24bb4a0a3a27e2cf74027c5`，49,623 字节），恢复到内存库后迁移 17 项、表 47 张、触发器 40 个，完整性正常，外键检查无异常。R2 对象数为零。备份只保存在本机受保护目录，未暂停线上写入，未做独立云端备份。准入按现行 format 2 执行；format 3 发布证据草案和对应测试改动仍留在工作区未提交。
- 没有新增迁移，未轮换密钥。Worker 从 `fcce21b5-2ead-4f4b-8699-007ac5b2a767` 切换到 `7b63453d-1818-49a2-9e8b-991ac6e1aa60`，新版本承接 100% 流量。
- 上线后只读检查通过：就绪返回 200，六项业务告警均为零，接口目录返回 134 个方法和路径组合，首页、登录、法务、发现、订单和后台页面均返回 200。未在生产站写入测试内容或执行真实交易。

### 2026-12-19 付款按钮修复生产发布

按[生产发布流程](operations.md#版本准入与回滚)上线 `839b95c`，含 `26a0cdd` 付款确认未完成时不显示付款与取消按钮，及属性测试依赖补齐。

- Ubuntu `ci` 快照 `1a9db21c9c27a798c16ac3ca98d91f2b9f68646c61462edcf7d3fc07103a845b`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.hmR21wQO`；`worker` 快照 `da8c7139d853e3f290492ec30ed39b50dfadc7d57a3aea60f4a9028dab2bf2a2`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.cXA97N3e`。418 项集成测试、135 次 HTTP 检查和 29 条 Chromium 流程通过，Worker 登录、媒体、阅读撤权和重启检查通过；ESLint 保留 4 条既有警告。
- 本机恢复演练通过。生产 D1 两次导出一致，恢复到内存库后迁移仍为 17 项、完整性正常、外键检查无异常。R2 对象清单为零。备份保存在受保护的本机目录，未做独立云端备份，未暂停线上写入。准入按现行 format 2 执行；工作区另有 format 3 强化草案（含独立备份回执）未提交，云端备份账号未就绪。
- 没有新增迁移，未轮换密钥。Worker 从 `ff8abb63-5712-48f1-8d0d-2be53c70b769` 切换到 `fcce21b5-2ead-4f4b-8699-007ac5b2a767`，新版本承接 100% 流量。
- 上线后只读检查通过：就绪返回 200，六项业务告警均为零，接口目录返回 134 个方法和路径组合，首页、登录和法务页面正常，订单与后台页面保留登录返回路径。未在生产站写入测试内容或执行真实交易。

### 2026-12-18 知识库管理生产发布

按[生产发布流程](operations.md#版本准入与回滚)上线 `b81c057`，含管理员知识库管理、栏目、内容接口和深模块迁移。

- 重跑 Ubuntu `ci` 和 `worker`，两份快照各 411 个文件逐一核对与提交一致。415 项集成测试、135 次 HTTP 检查、29 条 Chromium 流程全部通过。离线 Worker 验证登录、知识库写入、媒体权限、阅读撤权和重启。独立副本完成 OpenNext 构建与 Wrangler 上传预检，仍有打包警告。
- 本机恢复演练和 14 项运维与维护测试通过。生产 D1 两次导出一致。恢复到内存库并演练新增迁移，原有 43 张表行数不变，完整性和外键检查通过。R2 两次查询均报告零对象。备份保存在受保护的本机目录，未做独立云端备份，未暂停线上写入。
- `pnpm run deploy:database` 只应用了 `20261218_060000_kb_sections`，第 4 批，累计 17 项。核对两列、栏目表、索引与四个触发器，外键检查无异常。旧版仍就绪。保留原密钥，Worker 从 `8c0b2521-d848-4ab3-bd72-3a4535e6f3ce` 切换到 `ff8abb63-5712-48f1-8d0d-2be53c70b769`，新版本承接 100% 流量。
- 线上 40 项只读检查通过。接口目录返回 134 个方法和路径组合，其中 17 个属于知识库管理，匿名读取管理接口返回 401。另查后台列表、新建和详情页，三处均跳转登录并保留返回路径。就绪返回 200，六项业务告警均为零。未在生产站写入测试内容或执行真实交易。

### 2026-12-18 深模块迁移

- Ubuntu 最终 `ci` 通过。410 个模块、1,300 条依赖无违规，类型检查通过，31 个测试文件共 415 项通过，生产构建完成，135 次 HTTP 检查和 29 项 Chromium 测试通过。初始迁移保留 4 条未使用参数警告。
- 独立离线 `worker` 通过权限、媒体、知识库写入、阅读授权及撤销、重启检查。Wrangler 记录 `workers.cloudflare.com` 的 `EAI_AGAIN`。未连接生产服务，未执行真实交易或发布。
- 见逐组实施记录。语法树迁移处理 545 个模块引用。保留路由入口，独立扫描确认应用和 HTTP 不再导入存储，包不反向引用应用。
- `pnpm lint:boundaries` 在正常样例通过。临时向包内测试添加 `import '../lib/impl'`，检查以 `tests-through-entrypoints` 退出 1，恢复后通过。隔离夹具覆盖全部七条规则，包括仅类型导入和反向依赖。
- 迁移过程中固定请求编号对照 134 条 Hono 路由清单、63 个匿名请求和 8 个回跳样例。路由、状态和响应相同，两条管理页回跳变化见 L30。差分样例只覆盖匿名请求。交易、身份、审核和并发发布由业务测试验证。
- 读者订单页与 v2 共用退款投影，旧接口仍独立于退款流水表。游客查单显式选取回执字段。管理员删除使用确认弹窗，取消后保留原因。创作者新建即发布时，笔记和审计在同一 D1 批次写入。

### 2026-12-18 管理员编辑知识库

基于 `9aa5e09`，在 知识库管理增加设置、栏目、笔记和回收站。复用既有集合查询，新增 16 个 [Hono 方法和路径组合](api.md#知识库管理)。D1 迁移 `20261218_060000_kb_sections` 只在隔离环境执行，未发布。

Ubuntu `bash scripts/wf-ubuntu.sh ci` 快照 `c8ea96f63d07b30a6045c65f1da4952bbb9c73d1b1c1c50b20dc6ae996a4b6d9`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.8hPnNUDn`。修正跨栏翻页和回填正文标签后，410 项集成测试、生产构建、135 项 HTTP 检查和 29 条 Chromium 流程通过，退出 0。覆盖 320 像素宽度下建库、分栏、保存草稿、编辑发布、删除和恢复。初始迁移保留四条未使用参数警告，构建有打包警告。

Ubuntu `bash scripts/wf-ubuntu.sh worker` 快照 `fdf0fb1781b3fd2efb558b46f42881f03ca29bbfbc286a7f031db8aadb5b44ea`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.bDemJNyD`。本地 Worker 和临时 D1 验证读者无权建库、管理员建库、添加栏目和私有草稿、审计对象、授权与撤权、媒体和重启，退出 0。此快照早于文本域标签修正。构建有警告，离线 Wrangler 读取 `Request.cf` 时出现 `EAI_AGAIN`，使用默认值。

两次快照后在本机复现并修复回收站计数和公开状态错误。新增回归用例先失败，修复后 `pnpm run test:int tests/int/admin-kbs.int.spec.ts tests/int/admin-api.int.spec.ts` 的 14 项测试通过。补齐测试响应类型后，定向 ESLint、TypeScript 和[本机扩展检查](#扩大检查范围)的 402 项测试通过。扩展检查排除创作和媒体两组，这两组已在 Ubuntu 隔离 CI 执行。

### 2026-12-18 Hono 全站接口

基于 `a407692` 的工作区新增 [API v2](api.md)。本地 Next.js 的 `GET /api/v2` 列出 118 个不同的方法和路径组合。账户、创作者、管理员、售后和子站管理的 39 个 GET 请求在匿名状态下均返回 401。[接口测试](../tests/int/hono.int.spec.ts)按路由目录复查这些入口和跨来源写入。新增这项遍历后，本机七组快速测试共 100 项（含 16 项接口测试）及类型检查通过。

Ubuntu 隔离 CI 快照 `09d4f546d5e0e5e67d198a024dae0b7cb2346f0e2ca8aa144a301a25410ba4c2`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.2DvasuG7`。通过 402 项集成测试（含当时的 15 项 Hono 测试）、生产构建、113 项 HTTP 检查和 28 条 Chromium 流程，退出 0。初始迁移有四项既有未使用参数警告，构建有警告。[HTTP 检查](../scripts/verify-preview.mjs)使用一次性注册账户验证模拟付款、他人订单隔离、退款审核和会员撤权。没有验证真实邮件、第三方授权或真实收退款。

Ubuntu [Worker 验收](../scripts/wf-worker.sh)快照 `03c1c65a2becc0594ba31c1f026a8f6317cfb315f8f6e27c94a7daf9e02a3be2`，目录 `/home/wf-ubuntu/openknowbase-20261214/run.LHFXljSo`。会话、角色隔离、沙盒关闭、媒体、会员阅读和重启检查通过，退出 0。用隔离 D1 写入测试订单和授权。授权前后，新旧接口分别返回一致的预览和全文。撤权后 v2 仅返回预览，不含正文。构建有打包警告，离线环境中 Wrangler 获取 `Request.cf` 时出现 `EAI_AGAIN`，使用默认值完成验收。

随后按[生产发布流程](operations.md#版本准入与回滚)上线 `a10a461`，包含密码眼睛按钮 `ff567c6`。已核对上述两份快照的应用源码与提交一致。生产 D1 两次导出一致，恢复副本通过完整性和外键检查，迁移仍为 16 项。R2 对象数为零。备份保存在受保护的本机目录，未做独立云端备份。没有执行数据库迁移或轮换密钥。

生产 Worker `8c0b2521-d848-4ab3-bd72-3a4535e6f3ce` 承接全部流量，回退版本为 `237079e5-38f7-40a4-aeba-6e8b07912fcd`。26 项线上只读检查通过，覆盖登录页密码图标、静态资源、新旧接口、接口目录、法务页面数据和匿名访问限制。上线前后六项业务告警均为零。

### 2026-12-17 英文版生产发布

按[生产前预览](operations.md#生产前预览)验证 `f93f168` 的应用代码。Ubuntu 快照另含本地发布工具、测试及文档调整。CI 和 Worker 压缩包分别以 `fa1143ef` 和 `162448ca` 开头，解包后 338 个文件的内容和权限一致。集成测试 387 项、HTTP 67 项、浏览器 27 项通过。Worker 登录、媒体、阅读和重启通过。支付、退款和撤权只覆盖沙盒。

本机 `wf-ubuntu` 曾把 JSX 中的英文密码标签、动态赋值和密钥格式判断误判为凭据。先用最小用例复现，再限定可接受的语法位置。写入接口测试改用随机密码。技能的 `test_dev.py` 共 16 项通过，包括同一行有其他凭据时继续拦截。下次更改扫描器时，从技能库根目录运行 `python3 -IB -m unittest discover -s wf-ubuntu/tests -p test_dev.py`，复查源码工作树和提交快照，再上传。

生产 D1 在受保护的本机目录导出两次，内容一致。R2 对象清单为空。未做独立云端备份。先在导出副本演练，再执行 11 项迁移，线上共 16 项。原表结构及行数在演练中保持不变。生产外键检查正常，六项业务告警为零。生产 Worker `237079e5-38f7-40a4-aeba-6e8b07912fcd` 承接全部流量，原版本 `80d3689e-4123-46bd-ab5d-ad33e756444d`。上线后 22 项只读检查通过。访客访问后台订单页时，检查中文页面的跳转标签、登录页及返回路径。此处可由 Next.js 返回 HTTP 200 后跳转。

### 2026-12-17 英文前台

在本机隔离副本中执行 `pnpm migrate && pnpm seed && pnpm build`。英文首页原导航在 320 像素下首尾入口相差 44 像素，旧的整页宽度检查仍通过。给[首屏测试](../tests/e2e/layout.e2e.spec.ts)补上首尾入口位置断言，在修改样式前复现失败。缩短英文书库入口并调整小屏间距后复查 320、768 和 1280 像素。用 `pnpm run test:int`、`node scripts/verify-preview.mjs` 和 `pnpm run test:e2e` 核对英文示例、中文后台和跨区跳转。未连接实际商户或投递真实邮件。

### 2026-12-17 前台入口与筛选

从 `9ab70b0` 的本地工作区复查发现与阅读。运行 `pnpm run test:int tests/int/access.int.spec.ts tests/int/discovery.int.spec.ts tests/int/maintenance.int.spec.ts`，改前 64 项通过。隔离副本保留旧页面并补上新测试后，登录和访客阅读按钮、创作者入口、失效分类提示共 4 项失败。修复后 72 项通过。两份业务测试均已列入快速检查。

首页和详情页的 `git hash-object` 分别为 `67f29051c2a1` 和 `af04b920df86`。快速检查的 84 项集成测试、变更文件 ESLint 和 TypeScript 检查均通过。本机独立样例库执行 `pnpm build` 后运行 `pnpm run test:e2e tests/e2e/frontend.e2e.spec.ts tests/e2e/layout.e2e.spec.ts tests/e2e/commerce.e2e.spec.ts`。首次新增的阅读断言在跳转完成前取到了旧地址，改为分别从我的知识库和首页进入，复测 16 项全部通过。320 和 1280 像素下均核对了两种阅读按钮的名称和目标。未改动常驻预览或线上环境。

### 2026-12-17 Mintlify 界面

主题接口由 [Vitest 契约测试](../tests/int/theme.int.spec.ts)检查，见 L23。用隔离副本运行 `pnpm run test:int tests/int/theme.int.spec.ts`。正常输入退出 0。逐项恢复订单探针的旧文字色和旧背景色，删除基础声明但保留条件覆盖，让订单样式引用发现页局部变量，让停用页和 Payload 分别读取主站导航高度，删除 Payload 主题导入。七次均在对应断言退出 1。恢复后退出 0。页面布局仍由 [Playwright](../tests/e2e/layout.e2e.spec.ts) 验证，见 L22。

增加契约测试后，快速检查通过 56 项。隔离副本的 `pnpm test` 自动执行新测试，375 项集成测试和 25 条 Chromium 流程通过。类型检查和生产构建通过，警告与下方改造记录一致。

在 `9ab70b0` 上替换共用主题。在 macOS 隔离副本中运行 `pnpm migrate`、`pnpm seed`、`pnpm build`、`node scripts/verify-preview.mjs` 和 `pnpm test:e2e`。集成测试使用另一份临时数据库。未发布。

- 用 PostCSS 和 TypeScript 语法树迁移 17 个文件中的 597 处 `var()` 调用和 34 处定义。反向映射后逐字节比对一致。再次运行无改动。扫描范围包含停用页的内嵌样式和订单测试中的 `cssText`。
- 订单测试仍取旧颜色变量，误把当前步骤的底色判为透明。改用新主题变量并检查底色非透明。管理入口测试先登录到运营页，再打开 `/admin`。登录回跳只允许指定的业务路径。
- 320 像素下，长标题使后台账户入口完全不可见。固定使用样例管理员的长标题，在旧样式下复现失败。见 L22。
- 复测通过 374 项集成测试、57 个 HTTP 请求和 25 条 Chromium 流程。抽查 34 个路径的 40 个页面状态，每个状态都在 320、375、768、1024 和 1280 像素下检查，未发现整页横向溢出。修复后长标题旁的账户入口完整可见。
- `pnpm typecheck`、`pnpm lint` 和生产构建通过。初始迁移仍有 4 个未使用参数警告，构建报告有警告。未验证线上环境或真实付款。

### 2026-12-17 交易队列

用已迁移的内存库创建一次结账。原逻辑对有会话和有效补偿计划的 31 分钟待付单同时发出告警并加入队列，却漏掉了 20 分钟待付且补偿已停的后台记录。修正后，核对正常的订单不再误报，补偿逾期的订单进入队列。缺少会话或计划的超时订单仍会告警。未改动资金、授权或补偿写入。

### 2026-12-17 预生产账户

预生产原库已完成 16 组迁移，用户和知识库均为空。一次性导入后，独立查询确认四个账户、一条测试分成、一个在售商品、公开和会员笔记各一篇、初始化审计一条。订单、授权和外键错误均为零。四个账户逐一登录、打开对应角色页面并退出。创作者能读会员正文，游客和两名读者只能看到摘要。未下单。

远程开发绑定在只读查询前未建立连接。改用 Wrangler 文件导入。首次导入后 JSON 解析失败，先核实审计和行数，未重发写入。用只含计数查询的文件复现上传进度混入标准输出，再用同一文件验证独立回读审计的修正。

### 2026-12-17 目录和订单修正

在原页面复现了 301 条结果的错误总数和订单主按钮颜色冲突。修正后，发现页 20 项、订单页 14 项集成检查通过。目录用例按 300 和 301 条分别渲染第 50 页，核对数量、加载入口及公开接口字段。订单用例覆盖注册、下单、支付、阅读和异常返回。浏览器流程另查计算颜色。

### 2026-12-17 全站界面整备

在 `d13596b` 上统一页面排版和表单确认方式。用隔离样例数据，在 320、375 和 1280 像素宽度检查页面。在两个管理员窗口先后提交同一账户的分成约定。旧窗口应提示核对最新约定并保留输入，读者看到的分成应以先登记的约定为准。初次多窗口测试因管理员页面创建方式报 `Please use browser.newContext()`，见 L15。调整后多窗口测试通过。截图复查发现 320 像素宽的后台导航有孤字，见 L16。浏览器脚本直接读取页面宽度，避免引用测试进程里的变量。临时恢复旧样式后，第四项文字占两行。新样式下七项均为单行，导航共两行。

最终应用文件哈希为 `eadf4fc97ec4a743eb27274481ea8c8ba358e23df407dc69a88f28e2ea190afd`。Ubuntu CI 和 Worker 两份归档中 335 个文件逐一比对一致。TypeScript、生产构建、359 项集成测试、57 项 HTTP 检查和 22 条 Chromium 流程通过。离线 Worker 的登录、媒体、阅读权限和重启检查通过。初始迁移仍有四个未使用参数警告，构建有警告。断网时 Wrangler 使用默认请求信息。此次只验证隔离环境，未发布。

### 2026-12-17 登录和支付渠道切换

首轮 Ubuntu 脚本因固定局域网地址与现行 SSH 配置不符而在传输前停止。改用已核验的稳定别名后，检测到并行迁移期间旧支付路由仍在引用已移除的处理函数。移除旧路由后，347 项测试通过，2 项失败。账户用例没有指明模拟渠道，文档还有四处旧链接。补齐渠道并新增真实订单缺少授权时返回 503 的断言，更新链接。

再次验收时 357 项集成测试和 57 项 HTTP 请求通过，浏览器 17 项通过。读者购买流程遇到本地 D1 锁冲突。使用 L14 的修复和新建的隔离数据库重跑，不对原付款流程做自动重试。

- 在 `ef092fc` 加工作区改动上，`bash scripts/wf-ubuntu.sh ci` 与 `bash scripts/wf-ubuntu.sh worker` 均退出 0。两次上传的快照 SHA-256 相同，为 `a71d128537a5211e90bd9a96eb7714fbbad06520c29b884a91a0d68acaf19590`。镜像 `local/openknowbase:d0ac69b43adf0dcb0b61`。工作目录分别为 `/home/wf-ubuntu/openknowbase-20261214/run.mju4wWPy` 和 `/home/wf-ubuntu/openknowbase-20261214/run.d3cvj9RE`。
- 复查应用、脚本与测试使用 `git ls-files -z -co --exclude-standard src public tests scripts | xargs -0 git hash-object | shasum -a 256`，结果为 `15181bc05817e8c4548903b20bfc5d5a02f2dc26fb4b30f44b95aa84cb29820f`。验收后只补文档记录。
- 迁移、初始化、类型检查、生产构建、27 个文件共 358 项集成测试、57 项 HTTP 检查及 18 条 Chromium 流程通过。复查邮箱注册、购买、换机找回、续读、售后、审核退款、撤权和收益冲销。旧号绑定用隔离测试，第三方授权与商户响应使用替代数据。
- Worker 用一次性数据库注入阅读授权和绑定后的邮箱。核对邮箱和旧手机号登录均能读原订阅，另验媒体权限、访客限制和重启。未通过此步骤发送邮件或实付。断网环境下 Wrangler 获取 `Request.cf` 报 `EAI_AGAIN`，使用默认值。ESLint 零错误，初始迁移有四个既有未使用参数警告。构建报告警告。
- 未发送真实邮件，未操作线上身份提供商、商户、资金或生产数据，未部署或设置定时器。新版本按[现场清单](pilot-acceptance.md)验收。[云资源清单](launch.md)区分已确认缺失、已存在和待核实的配置。

### 2026-12-17 邀请制试运营

- 在 `ef092fc` 和已有交易改动上继续工作。基线 39 项通过。新增手机验证、补偿、渠道对账、工单、收益五组迁移。独立验收复现异步失败漏报，修复及守护见 L10。新增[旧订单检查](../tests/int/pilot-acceptance.int.spec.ts)，缺少分成快照时不发起 Stripe 收款。
- 首轮 284 项集成和 57 项 HTTP 检查通过。浏览器购买流程切换注册方式后，等待验证码超时。调整为先等待模拟短信表单可用，再填手机号。第二轮类型检查发现发布脚本测试的子进程缺少环境字段，补上测试环境和一次性值。用 [运维测试](../tests/int/operations.int.spec.ts)验证缺少证据时的退出码。生产入口不会因查询部署失败而自动换掉账户签名密钥。
- 后续浏览器检查定位到验证码提交时重复等待已隐藏的同意框，修复见 L12。另用非持久 D1 复现 L11。按 75% 分成，990 分订单入账 743 分，并发登记一笔，退款后余额为负 743 分。将[收益测试](../tests/int/earnings.int.spec.ts)切换到实际 D1 绑定后，三项通过。
- 最终应用以 `git ls-files -z -co --exclude-standard src public tests scripts | xargs -0 git hash-object | shasum -a 256` 核对。两次运行前和结束时均为 `f8641cf5eac0c3f9495f096bff895bb3f1dd6635d03a08d37ec8f2b2ada5a086`。运行后仅补验收文档。两份 Ubuntu 快照包含项目文档和配置。
- `bash scripts/wf-ubuntu.sh ci` 退出 0。快照 SHA-256 为 `ca927e85a115f93b72aec4f8a33aaa8ba38b9e38109c42bd64a8fe0af468ff58`，工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.XDVBqVLs`。迁移、初始化、类型检查、25 个文件 297 项集成测试、生产构建、57 项 HTTP 检查及 18 条 Chromium 流程通过。ESLint 为 0 错误，初始迁移文件仍有 4 个未使用参数警告。构建提示有警告。浏览器验证了邀请审核、换机找回和旧会话失效、续读、退款审核、售后办结以及创作者收益冲销。使用模拟短信和模拟付款。独立交易测试使用替代渠道响应。
- `bash scripts/wf-ubuntu.sh worker` 退出 0。快照 SHA-256 为 `d179b69a6c89ddb5618ce89d1ed96c004e47d250a460eec5a1583629f181b65f`，工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.yHJoRxYo`。OpenNext 打包、本地 Worker 就绪、登录、媒体权限、阅读权限和重启复查通过。容器断网，Wrangler 获取 `Request.cf` 时出现 `EAI_AGAIN`，使用默认占位数据。测试授权直接写入临时库。另由运维测试在一次性 D1 和 R2 上验证简化的导出、恢复和副本撤权。
- [现场清单](pilot-acceptance.md)记录真实短信和资金验收边界。未执行云端迁移、发布、真实短信、真实商户操作或外部调度。

### 2026-12-17 试读购买与审核退款

- 基于本地 `main` 的 `ef092fc`。改动前，交易、账户和阅读三个文件 49 项通过。新增[交易迁移](../src/migrations/20261216_160000_transactions.ts)后，旧测试库缺表，就绪检查返回 503。同步建表并保留缺表反例。首轮 Ubuntu 检查发现后台操作测试仍用旧交易接口，补齐服务替身和审核、对账分流断言。
- 在隔离 D1 使用实际迁移、实际 Stripe 适配器和替代的网络响应，核对人民币分、签名、重复通知、三天后的续读数据及退款结果。另测金额和流水不符、退款超时、过期审核表单、权限回滚与重试。详见[交易测试](../tests/int/commerce.int.spec.ts)和原 Stripe 适配器测试（现已替换为 [Airwallex 测试](../tests/int/airwallex.int.spec.ts)）。
- `bash scripts/wf-ubuntu.sh ci` 快照 SHA-256 为 `1ede3e37c89016fb71a9c3880bf64b923549e47090decc41f21fb200aae2727c`，工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.FhbsPjjT`。迁移、初始化、类型检查及 19 个文件 219 项集成测试通过。ESLint 为 0 错误、4 个既有警告。生产构建、57 项 HTTP 检查、16 条 Chromium 流程通过，退出 0。[新读者流程](../tests/e2e/buyer-journey.e2e.spec.ts)在第二个空白浏览器环境登录，并检查退款后两个环境都无法再获取会员正文。未操作真实商户、部署或执行生产迁移。
- 补充服务端脱敏日志和[支付页异常断言](../tests/int/payment-pages.int.spec.ts)后，再次运行 `bash scripts/wf-ubuntu.sh ci`，退出 0。最终应用快照 SHA-256 为 `a7984b7c9a0e818b317df12f0150692c031139bec3ab47ce84c488bc309e1f49`，工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.3sYe17oi`。生产构建、219 项集成测试、57 项 HTTP 检查和 16 条 Chromium 流程通过。ESLint 仍有 4 个既有警告，构建提示有警告。运行前后 `git ls-files -z -co --exclude-standard src public tests scripts | xargs -0 git hash-object | shasum -a 256` 均为 `ce89f1860141e65d22eb14f32113f5dd34eca6e0c7c499bdd88a5ecadffa792b`。随后仅更新文档并单独复查维护测试。未运行 Worker 专项检查。

### 2026-12-16 Ubuntu 快照修复

- `wf-ubuntu` 通用快照扫描器把登录表单 `autoComplete` 的 `new-password` 和 `current-password` 误判为凭据。扫描器只识别 JSX 属性里使用这两个标准值的字面量条件表达式。回归测试核对上传字节，并验证表达式内替换成疑似凭据或同文件另有疑似凭据时依然拒绝。
- 审核 `src/app/(frontend)/_identity` 的三文件快照后，`dev.py run` 在 Ubuntu 隔离容器中确认 [登录表单源码](../src/app/(frontend)/_identity/Forms.tsx)存在，退出 0。任务 `6d1270ccf523489e839cf5960298cbe4`，快照 SHA-256 `1a02fb3f96bfc012b0835bfcfa5b259489bb71aeb88260c5f27fdf6f4d020870`。
- `bash scripts/wf-ubuntu.sh ci` 在 Ubuntu 24.04 的隔离 Docker 容器中执行当前工作区快照，退出 0。迁移、初始化、类型检查和生产构建通过，ESLint 为 0 错误、4 个既有警告，17 个测试文件共 174 项集成测试、57 项 HTTP 检查及 15 项 Playwright 流程全部通过。单独的 Worker 检查未运行。
- 项目快照 SHA-256 `ed69e648d07c7d3cf6cfca74465b0e36dd8847edc0f26db5f9da85fd59e7afab`。Ubuntu 工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.fcdoeDmp`，运行镜像 ID 为 `sha256:bce2be9023916d9a2b58e5959c76536cfbe841add2c39dcbc442494f1603d060`。

### 2026-12-16 Clay 界面改造

从 `main` 的 `87fbb3e` 和接手时未提交的术语调整继续。统一公共发现、阅读、账户、交易、创作、运营、法律、Payload 和 `/learn` 的界面。复用了原有页面、接口和表单动作。子站继续通过 JSON 接口提供内容。

- 主导航搜索改为原生锚点。跨页打开时，搜索框能直接获得键盘焦点。搜索提交后跳转到目录结果。从 320px 到 1280px 检查导航，账户弹出层通过 Enter、Tab、Escape 和焦点返回检查。强制颜色模式隐藏首屏装饰背景，并给当前筛选项保留轮廓。发现与阅读
- 第一次浏览器回归暴露了运营表单名称问题。隔离副本复现后改用从可访问树隐藏的无文字图标。停售、解除停售、阅读限制、恢复和退款专项用例均通过。[经验台账 L7](#经验台账)
- 在 macOS 的隔离数据副本中运行 `pnpm build`、`pnpm run test:int`、`pnpm test:e2e` 和 `node scripts/verify-preview.mjs`。生产构建通过，17 个文件共 174 项集成测试、15 项浏览器流程、25 个业务路由模式和 57 个 HTTP 请求通过。Ubuntu 快照传输在测试开始前被拦截，验收证据来自本机隔离生产预览。Worker 和线上环境未验收。
- 在 Chromium 的 1280px 和 375px 视口检查 27 个页面，页面无横向溢出，受测业务表单控件均有可访问名称。Payload 列表原有的逐行复选框缺少独立名称。首页另外在 320–1600px 的 13 种宽度验证三张 WebP 解码和首屏文字对比度。按截图中各行文字覆盖的背景像素保守估算，大标题最低 3.87:1，正文最低 11.99:1。手机 Payload 菜单验证了当前项高亮，`/learn/retired` 继续返回 HTTP 410。

### 2026-12-16 部署与单 Worker 构建

本次任务在 macOS arm64、Node.js 26.14.0、pnpm 11.29.1 上执行 `pnpm deploy`。起点为 `main` 的 `ba485d8`，工作区干净。

- 第一次部署的远程迁移和 `PRAGMA optimize` 退出 0。`opennextjs-cloudflare build` 在「Collecting page data using 9 workers」阶段失败：多个 workerd 同时打开本地 D1 文件，报 `SQLITE_BUSY`，退出 1，Worker 没有上传。[经验台账 L6](#经验台账)记录该错误。
- 在 [Next.js 配置](../next.config.ts)把 `experimental.cpus` 设为 1。本机 `pnpm build` 显示「Collecting page data using 1 worker」，退出 0。
- 再次运行 `pnpm deploy`，退出 0。远程迁移输出 `Done.`，Workers 上传成功，版本编号 `eab3ee7f-55eb-449d-ad38-be8d559eedfb`。部署后 `GET /api/health/ready` 返回 `{"status":"ready"}`，首页返回 200。
- 新增[维护测试](../tests/int/maintenance.int.spec.ts)守住单 worker 配置，并更新路由与存储和本条记录。[快速检查](#快速检查)通过 4 个文件共 45 项，维护测试 ESLint 和 TypeScript 检查均退出 0。在 `tmp/` 的隔离副本中去掉 `cpus: 1` 后，目标用例失败。没有重跑浏览器、Worker 本地预览或全量集成测试。

### 2026-12-16 经验台账与自动守护

本次任务由当前会话负责，范围见项目交接。基于 `main` 的 `feab339` 和接手时的未提交改动，环境为 macOS arm64、Node.js 26.14.0、pnpm 11.29.1、Vitest 4.0.18。目标是把已发生的错误转成可复查的条目和自动检查。未改业务代码。

- 在[经验台账](#经验台账)登记 5 条记录：登录锁并发覆盖、会员笔记存储范围检查缺口、初始化链路误导、文档链接漂移和上一轮临时文件遗留。每条写明触发与根因、动作、守护用例、失效条件和证据。当时的复盘流程规定新错误如何查重、补守护和退役。
- 新增[维护测试](../tests/int/maintenance.int.spec.ts)，检查本地文档链接与锚点可达；台账每条都有真实存在的守护用例且列入[快速检查](#快速检查)；首次运行说明保持 `pnpm migrate && pnpm seed && pnpm dev` 链路和[初始化失败](#初始化失败)入口；[维护入口](../AGENTS.md)保留台账链接、复盘链接和 `tmp/` 清理要求。维护测试已加入快速检查。
- [快速检查](#快速检查)运行 4 个文件共 44 项，全部通过：阅读 29、写入 8、登录 3、维护 4。维护测试文件 ESLint 和 TypeScript 检查均退出 0。[扩大检查](#扩大检查范围)的本机命令通过 15 个文件 165 项。
- 在根目录 `tmp/` 下的隔离副本验证守护是否有效。基线通过，退出 0。分别把文档锚点改错、把台账里的守护用例名改掉、把维护测试从快速检查的测试命令移到只有 ESLint 的命令、拆开首次运行的三条命令、删除入口的 `tmp/` 清理要求，目标断言均失败，退出 1。第一次删测试命令时维护测试仍通过，原因是 ESLint 命令也含该文件路径；已改为只核对 `test:int` 命令行，再测退出 1。恢复后副本通过，退出 0。原工作区的文件没有参与改动，副本和日志已清理。没有运行创作、媒体、浏览器、Worker 或线上检查。

### 2026-12-16 初始化与目录复查

在 `main` 的 `feab339` 和未提交改动上维护文档。现场记录显示迁移输出 `Done.` 后，初始化因缺少 `PAYLOAD_SECRET` 退出 1。已将[首次运行](../README.md#本地运行)改成迁移和初始化成功后才启动，并补充[恢复步骤](#初始化失败)。

- 在 macOS、Node.js 26.14.0 的临时副本中，用已有依赖执行 [package.json](../package.json) 的 `migrate` 和 `seed` 脚本。迁移成功后，分别取消本地模式、去掉密钥、设置过短的样例密码。三次初始化均退出 1，数据库里仍有 0 个账号、0 个知识库。[就绪检查](../src/packages/health/server.ts)中的查询此时已能执行。
- 按首次运行说明导出变量后，初始化和重复初始化均退出 0。两次查询临时库，均有 6 个账号和 8 个知识库。第二次识别到已有媒体探针。另用模拟命令确认迁移或初始化失败时不会执行 `pnpm dev`。原工作区的数据库没有参与复查。
- 对照调用方补全目录规则。复查命令为 `pnpm run test:int tests/int/access.int.spec.ts tests/int/discovery.int.spec.ts tests/int/write-api.int.spec.ts tests/int/loginAttempts.int.spec.ts`。修改前后均通过 49 项。目录测试模拟了 `listBases` 和匿名身份。创作者页面、站点地图和不同读者的卡片只核对了源码，未启动网站或运行浏览器测试。

### 2026-12-16 重建维护入口

本次任务由当前会话负责，范围和工作区见项目交接。基于 `main` 的 `feab33999bd5e863b7c39cc7781ec6ff9de451ae` 和接手时的本地改动。环境为 macOS arm64、Node.js 26.14.0、pnpm 11.29.1、Vitest 4.0.18。

- 起点是清空旧文档后的工作区。快速检查中的三个测试文件原有 39 项，全部通过。写入测试只核对默认公开笔记。阅读端依赖已保存的阅读范围，因此补一项核对会员笔记回执和存储的测试，沿用现有测试入口。业务代码未改。
- 上述反例是隔离实验。首次在副本内运行 pnpm 触发依赖安装并退出 1，未进入断言。清理后改从根目录指定 `--root`。正常版本 8 项通过，改错后 7 项通过、目标断言失败，恢复后 8 项通过。三次退出码依次为 0、1、0。已清理临时脚本和副本。
- [快速检查](#快速检查)通过 40 项，其中阅读 29、写入 8、登录 3。单文件 ESLint 和 TypeScript 检查均退出 0。[扩大检查](#扩大检查范围)的本机命令通过 14 个文件的 161 项，包含这 40 项。没有运行创作和媒体两个文件、全量构建、浏览器、Worker 或线上检查。
- 独立只读复核从 `AGENTS.md` 找到了会员笔记的实现、测试、反例、恢复步骤和维护记录，并核对了正常和错误写入的预期。根据复核结果查证并补清了笔记时间检查、评论错误码、子站重试权限和浏览器测试前提。复核没有执行测试，运行结果来自本机命令。
- `git hash-object` 得到写入测试改前 `65fd65ab6bb746b41d638944867f56d8f5f9f11b`，改后 `d8176a2dca60be4ea9733aaba89d325337662832`。写入路由为 `33123fb5e137bb108f3246f36863950935f16ad3`，阅读实现为 `98e20a827ac2396731bc54ac2a66abd8d4a3b66d`。输入变了就重新核对，不能沿用本次结论。
