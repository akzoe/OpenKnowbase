# 验收与恢复

先读[本次交接](../project-context.md)。在仓库根目录记录 `git rev-parse HEAD`、`git status --short --branch` 和 `git diff --cached --stat`。已有改动也属于测试输入。对未提交的关键文件用 `git hash-object 文件路径` 记录内容编号。修改前后使用相同的命令、输入和环境。

## 快速检查

按[本地运行](../README.md#本地运行)安装依赖即可。下面四组测试覆盖阅读、脚本写入、登录修复和维护文档，无需启动服务或初始化本地数据库。

```sh
pnpm run test:int tests/int/access.int.spec.ts tests/int/write-api.int.spec.ts tests/int/loginAttempts.int.spec.ts tests/int/maintenance.int.spec.ts
pnpm exec eslint tests/int/write-api.int.spec.ts tests/int/maintenance.int.spec.ts
pnpm exec tsc --noEmit --incremental false
```

逐条检查退出码为 0。确认目标文件和用例确实运行。没有测试、跳过、只通过编译都不能证明行为正确。这里的 ESLint 只检查写入测试和维护测试文件，TypeScript 使用已有类型。改路由或数据模型后还要重新生成类型。

[Vitest 配置](../vitest.config.mts)按 `tests/int/**/*.int.spec.ts` 发现测试，使用 Node 环境，按文件串行执行。[启动文件](../vitest.setup.ts)会读取环境配置。新增用例放进对应测试文件，先验证正常输入，再验证确实能拦住错误。示例见[会员笔记反例](#会员笔记反例)。维护测试检查本地文档链接、锚点、经验台账的守护引用和入口检查项，见[经验台账](#经验台账)和[复盘与更新](#复盘与更新)。

改动发现页或运营后台样式后，在[已初始化的隔离预览](#扩大检查范围)中运行浏览器检查。目录流程覆盖搜索焦点、图片解码和窄屏布局。运营流程按可访问名称打开表单并提交处理原因。

```sh
pnpm run test:e2e tests/e2e/frontend.e2e.spec.ts tests/e2e/governance.e2e.spec.ts
```

## 扩大检查范围

本机想多测一些业务逻辑，又要避开持久的本地 D1 和 R2 数据时，运行以下命令。当前套件使用模拟对象、内存 SQLite 或不持久化的本地绑定。新增测试后先检查其数据来源。

```sh
pnpm run test:int --exclude tests/int/creator.int.spec.ts --exclude tests/int/media.int.spec.ts
```

[创作测试](../tests/int/creator.int.spec.ts)中，完整创作流程要设 `OKB_LOCAL=1` 并写入已迁移的 D1，未开启时会跳过。[媒体测试](../tests/int/media.int.spec.ts)会按文件名清理探测数据。两者都应在独立副本中运行。按[本地运行](../README.md#本地运行)设置环境并完成迁移和初始化后，可在该副本运行 `pnpm run test:int`，检查是否有跳过项。

需要跨页面、数据库或打包验收时，项目提供以下入口。它们从 Mac 经 [wf-ubuntu.sh](../scripts/wf-ubuntu.sh) 上传白名单内的工作区快照，包含未提交和未跟踪的源码、测试及维护测试读取的 Markdown。先核对目标主机、上传范围和授权。保留输出的 `Source SHA-256`、`Ubuntu workspace` 和最终退出码。

- `bash scripts/wf-ubuntu.sh check` 生成类型和后台导入表，迁移并初始化临时数据，运行 `pnpm lint`、`pnpm typecheck` 和 `pnpm test:int`。
- `bash scripts/wf-ubuntu.sh ci` 继续构建和启动 Next.js，等待就绪，执行 [HTTP 检查](../scripts/verify-preview.mjs)和 [Playwright 浏览器测试](../playwright.config.ts)。单独运行 `pnpm test` 时，先启动已初始化的服务，准备可用的 Chromium，让 `PLAYWRIGHT_BASE_URL` 与站点地址一致。运行测试的终端也要设置 `OKB_LOCAL=1`、`OKB_SANDBOX=1` 和初始化时的 `OKB_SEED_PASSWORD`，供[登录步骤](../tests/helpers/login.ts)使用。浏览器测试会改订单等数据。
- `bash scripts/wf-ubuntu.sh worker` 另走 [Worker 检查](../scripts/wf-worker.sh)，用 OpenNext 打包，在本地 Worker 中检查登录、文件、阅读和重启。模拟支付关闭，阅读授权由脚本写入测试库。此命令跳过上面的静态检查和集成套件。

[容器脚本](../scripts/wf-run.sh)准备依赖时可联网，以上三种模式的应用容器断开外网。[执行脚本](../scripts/wf-check.sh)定义具体顺序。`pnpm deploy` 会先迁移远程库再发布应用，[发布脚本](../scripts/release-cloudflare.sh)也会改远端。日常验收无需发布。

## 失败恢复

1. 记下首个失败的命令、输入、预期、实际结果和退出码。去掉个人信息和密钥。对比改动前的结果，区分环境故障、已有失败和本次引入的错误。
2. `/api/health/ready` 返回 503 时，核对当前副本的 D1 绑定、环境和[迁移清单](../src/migrations/index.ts)。[isReady](../src/lib/account-api.ts)只查询核心表的部分列，空库完成迁移也能返回 200。评论、子站、样例内容和 R2 要各自验证。
3. 写入超时或中断时，先用已有订单号、记录编号或子站操作键查结果。已保存就继续核对后续状态。无法判断是否写入时，暂停重复提交。迁移中断时核对实际表结构和迁移记录。保留原数据，优先在隔离副本复现。
4. 只撤销本次引入的错误，保留其他人的改动。修复后重跑失败用例和相邻流程。检查 `git diff --check`、暂存区和未跟踪文件，清除本次临时副本。把发生变化的事实记到[交接记录](../project-context.md)，相同结果无需再写一条。

### 初始化失败

`pnpm migrate` 输出 `Done.` 只说明迁移命令结束。即使迁移日志提到 `.env`，[初始化脚本](../scripts/seed.ts)仍要从自己的进程环境读取三个值。脚本在连接数据库前依次检查它们。

1. `OKB_LOCAL` 必须为 `1`。先确认当前目录是要写入的本地开发副本。
2. 提示「请先设置 PAYLOAD_SECRET」时，在运行 `pnpm seed` 的终端导出非空的 `PAYLOAD_SECRET`。首次初始化可用[本地运行](../README.md#本地运行)中的生成命令。已有环境用原来的值。
3. `OKB_SEED_PASSWORD` 去掉两端空白后至少要有 12 个字符。已有样例账号时使用原密码。不要把这两个值写进日志。

如果迁移已成功，且失败发生在这三项检查中，补齐后运行 `pnpm seed && pnpm dev` 即可。若报错涉及已有账号、草稿或审核版本，先核对已有数据，保留原副本。用新的开发副本重新走首次初始化流程。

## 登录修复

2026-12-14 的提交 `2e042e1` 修正了 Payload 在并发登录失败时清理会话的写入范围。用 `git show 2e042e1` 查看原始改动。把整行旧数据写回有可能覆盖数据库刚更新的失败次数和锁定时间。[补丁](../patches/payload@3.96.0.patch)只让清理步骤写入 `sessions` 和 `updatedAt`。

升级 Payload 时核对 [pnpm 补丁登记](../pnpm-workspace.yaml)，在安装依赖后运行 `pnpm run test:int tests/int/loginAttempts.int.spec.ts`。[三个用例](../tests/int/loginAttempts.int.spec.ts)调用安装后的 `incrementLoginAttempts`，用内存数据模拟并发和单次失败，检查锁定状态、会话与写入字段。上游提供同等修复时，在隔离副本验证去掉补丁后仍能通过，再决定是否移除。这里没有重放线上流量。

## 会员笔记反例

`POST /api/v1/write` 的回执与保存的阅读范围分别来自请求和写入数据。只看成功回执，可能漏掉把会员笔记存成公开笔记的错误。详见[写入规则](subsystems.md#写入接口)。

[写入测试](../tests/int/write-api.int.spec.ts)中的 `preserves the members audience in storage and reports the current base visibility` 调用真实 `POST`。知识库正常、受限、无生效版本时，预期均返回 201，`visibility` 依次为 `members`、`restricted`、`unpublished`。按返回的编号查内存表，三次都必须保留 `members`、指定的公开摘要和 `published`。测试替代了 Payload 的存储调用。实际阅读判断另见[阅读测试](../tests/int/access.int.spec.ts)。

复查测试能否发现错误时，按以下步骤操作。日常复查只需跑快速检查。

1. 在根目录 `tmp/` 下建空的临时副本，把绝对路径记为 `copy`。按原目录结构复制 `package.json`、`tsconfig.json`、`vitest.config.mts`、`vitest.setup.ts`、`src/lib/identity.ts`、[写入路由](../src/app/api/v1/write/route.ts)和写入测试。保持原工作区不变。
2. 留在仓库根目录运行 `pnpm run test:int tests/int/write-api.int.spec.ts --root "$copy"`。确认 Vitest 显示副本目录且全部通过。
3. 只在副本的 `createNote` 中把 `audience: data.audience` 换成 `audience: 'public'`，保留回执逻辑。再跑同一命令。只有目标用例应失败，保存值应显示期望 `members`、实际 `public`。
4. 从原工作区重新复制路由，再跑同一命令。全部通过后清理该副本，复查原文件内容编号。

## 经验台账

这里登记已经确认的错误、检查缺口和交付遗漏。触发、根因和动作各写一条，守护必须是能在副本里拦住旧错误的测试，或入口中的固定检查步骤。同类问题复发时更新原条目，不新增重复行。

| 编号 | 日期 | 类型 | 触发与根因 | 动作 | 守护 | 失效条件 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L1 | 2026-12-14 | 事故 | 并发登录失败清理会话时写回整行用户快照，覆盖新写入的失败次数和锁定时间。 | 保留[载荷补丁](../patches/payload@3.96.0.patch)，只写 `sessions` 和 `updatedAt`。 | `tests/int/loginAttempts.int.spec.ts`「keeps the lock when two stale failures cross the threshold together」 | 上游提供同等修复，隔离验证去掉补丁仍通过后移除补丁。 | [登录修复](#登录修复) |
| L2 | 2026-12-16 | 检查缺口 | 写入测试只核对成功回执，没核对保存的阅读范围；回执和存储值来源不同。 | 补会员笔记测试，同时核对回执和数据库记录。 | `tests/int/write-api.int.spec.ts`「preserves the members audience in storage and reports the current base visibility」 | 写入接口或字段模型被替换时，迁移守护用例并更新本行。 | [会员笔记反例](#会员笔记反例) |
| L3 | 2026-12-16 | 流程缺口 | `pnpm migrate` 输出 `Done.` 不代表初始化完成；`pnpm seed` 缺少环境变量时退出 1。 | README 串联 `migrate && seed && dev`，失败就停下；补充[初始化失败](#初始化失败)步骤。 | `tests/int/maintenance.int.spec.ts`「keeps the first-run chain and recovery instructions」 | 改动首次运行命令或初始化脚本后，同步说明和用例。 | [初始化失败](#初始化失败) |
| L4 | 2026-12-16 | 检查缺口 | 删除旧路由和文档后，人工检查链接和测试名容易漏。 | 用维护测试检查本地链接、锚点和台账里的守护引用，并列入快速检查。 | `tests/int/maintenance.int.spec.ts`「resolves local documentation links and anchors」 | 文档改用其他格式或生成器时，替换检查入口。 | [本次记录](#2026-12-16-经验台账与自动守护) |
| L5 | 2026-12-16 | 交付遗漏 | 上一轮在 `tmp/` 创建验证副本和日志后未清理，偏好已要求交付前清理。 | 在[入口](../AGENTS.md)第 3 步加入交付清理检查。 | `tests/int/maintenance.int.spec.ts`「keeps delivery cleanup and learning loop in the entry」 | 更换工作流程或入口文件时保留等效检查。 | [本次记录](#2026-12-16-经验台账与自动守护) |
| L6 | 2026-12-16 | 构建事故 | `pnpm deploy` 的 Next.js 构建收集页面数据时默认开 9 个 worker，多个 workerd 同时打开本地 D1 文件，报 `SQLITE_BUSY`，应用未上传。 | 在 [Next.js 配置](../next.config.ts)把 `experimental.cpus` 设为 1，让构建只开一个页面数据 worker。 | `tests/int/maintenance.int.spec.ts`「keeps the production build on one worker for the local D1 file」 | 构建不再在页面数据阶段访问共享的本地 D1 文件时移除。 | [部署记录](#2026-12-16-部署与单-worker-构建) |
| L7 | 2026-12-16 | 无障碍回归 | 运营操作用 CSS 文本画展开符号，符号进入表单的可访问名称。把符号改为隐藏的文本节点后，精确文字匹配仍会包含它。 | 保留原生展开控件，用空元素绘制装饰图标，避免改变标题文字和表单名称。 | `tests/e2e/governance.e2e.spec.ts`「强制停售保留已购阅读权，解除停售后由创作者开售，阅读限制可独立恢复」 | 替换运营操作控件时，在新入口保留展开与表单名称检查。 | [浏览器检查](#快速检查) |
| L8 | 2026-12-16 | 验收输入缺口 | Ubuntu 项目快照遗漏维护测试读取的 Markdown。 | 在项目上传清单中加入四个根目录文档及 `docs/` 中的 Markdown。 | `tests/int/maintenance.int.spec.ts`「resolves local documentation links and anchors」 | 文档测试迁移后，按其实际输入调整快照清单。 | [Ubuntu 快照修复](#2026-12-16-ubuntu-快照修复) |

## 复盘与更新

确认新错误、返工或检查漏报时，更新[经验台账](#经验台账)中的同一条，不重复登记。每条要写清触发条件、违反的约束、根因和范围，并附证据、守护和失效条件。

1. 先在台账按触发条件、约束和根因查重。同一故障复发时，补新的观察日期、证据和后果，先修漏掉的检查再改实现。
2. 能自动化的写成测试并放进[快速检查](#快速检查)。测试要触达真实入口，在副本里让旧故障失败、恢复后通过。不能自动化的写入[维护入口](../AGENTS.md)或本节的固定检查步骤。
3. 只有复查日期时注明是观察日。补反例、另一同类入口或误报条件时，更新已有条目的守护范围，不删原来的依据。
4. 上游修复、接口替换或前提消失时，在台账注明退役原因和替代保护，再改守护测试。找不到近期事故不足以撤销保护。
5. 按[验收与恢复](#验收与恢复)在[维护记录](#维护记录)写下改动、命令、实际受测内容和未覆盖项。重复处理同一事件时，台账和记录保持原内容。

## 维护记录

### 2026-12-16 Ubuntu 快照修复

- `wf-ubuntu` 通用快照扫描器把登录表单 `autoComplete` 的 `new-password` 和 `current-password` 误判为凭据。扫描器只识别 JSX 属性里使用这两个标准值的字面量条件表达式。回归测试核对上传字节，并验证表达式内替换成疑似凭据或同文件另有疑似凭据时依然拒绝。
- 审核 `src/app/(frontend)/_identity` 的三文件快照后，`dev.py run` 在 Ubuntu 隔离容器中确认 [登录表单源码](../src/app/(frontend)/_identity/Forms.tsx)存在，退出 0。任务 `6d1270ccf523489e839cf5960298cbe4`，快照 SHA-256 `1a02fb3f96bfc012b0835bfcfa5b259489bb71aeb88260c5f27fdf6f4d020870`。
- `bash scripts/wf-ubuntu.sh ci` 在 Ubuntu 24.04 的隔离 Docker 容器中执行当前工作区快照，退出 0。迁移、初始化、类型检查和生产构建通过，ESLint 为 0 错误、4 个既有警告，17 个测试文件共 174 项集成测试、57 项 HTTP 检查及 15 项 Playwright 流程全部通过。单独的 Worker 检查未运行。
- 项目快照 SHA-256 `ed69e648d07c7d3cf6cfca74465b0e36dd8847edc0f26db5f9da85fd59e7afab`。Ubuntu 工作目录为 `/home/wf-ubuntu/openknowbase-20261214/run.fcdoeDmp`，运行镜像 ID 为 `sha256:bce2be9023916d9a2b58e5959c76536cfbe841add2c39dcbc442494f1603d060`。

### 2026-12-16 Clay 界面改造

从 `main` 的 `87fbb3e` 和接手时未提交的术语调整继续。统一公共发现、阅读、账户、交易、创作、运营、法律、Payload 和 `/learn` 的界面。复用了原有页面、接口和表单动作。子站继续通过 [JSON 接口](subsystems.md#子站发布)提供内容。

- 主导航搜索改为原生锚点。跨页打开时，搜索框能直接获得键盘焦点。搜索提交后跳转到目录结果。从 320px 到 1280px 检查导航，账户弹出层通过 Enter、Tab、Escape 和焦点返回检查。强制颜色模式隐藏首屏装饰背景，并给当前筛选项保留轮廓。[发现与阅读](subsystems.md#发现与阅读)
- 第一次浏览器回归暴露了运营表单名称问题。隔离副本复现后改用从可访问树隐藏的无文字图标。停售、解除停售、阅读限制、恢复和退款专项用例均通过。[经验台账 L7](#经验台账)
- 在 macOS 的隔离数据副本中运行 `pnpm build`、`pnpm run test:int`、`pnpm test:e2e` 和 `node scripts/verify-preview.mjs`。生产构建通过，17 个文件共 174 项集成测试、15 项浏览器流程、25 个业务路由模式和 57 个 HTTP 请求通过。Ubuntu 快照传输在测试开始前被拦截，验收证据来自本机隔离生产预览。Worker 和线上环境未验收。
- 在 Chromium 的 1280px 和 375px 视口检查 27 个页面，页面无横向溢出，受测业务表单控件均有可访问名称。Payload 列表原有的逐行复选框缺少独立名称。首页另外在 320–1600px 的 13 种宽度验证三张 WebP 解码和首屏文字对比度。按截图中各行文字覆盖的背景像素保守估算，大标题最低 3.87:1，正文最低 11.99:1。手机 Payload 菜单验证了当前项高亮，`/learn/retired` 继续返回 HTTP 410。

### 2026-12-16 部署与单 Worker 构建

本次任务在 macOS arm64、Node.js 26.14.0、pnpm 11.29.1 上执行 `pnpm deploy`。起点为 `main` 的 `ba485d8`，工作区干净。

- 第一次部署的远程迁移和 `PRAGMA optimize` 退出 0。`opennextjs-cloudflare build` 在「Collecting page data using 9 workers」阶段失败：多个 workerd 同时打开本地 D1 文件，报 `SQLITE_BUSY`，退出 1，Worker 没有上传。[经验台账 L6](#经验台账)记录该错误。
- 在 [Next.js 配置](../next.config.ts)把 `experimental.cpus` 设为 1。本机 `pnpm build` 显示「Collecting page data using 1 worker」，退出 0。
- 再次运行 `pnpm deploy`，退出 0。远程迁移输出 `Done.`，Workers 上传成功，版本编号 `eab3ee7f-55eb-449d-ad38-be8d559eedfb`。部署后 `GET /api/health/ready` 返回 `{"status":"ready"}`，首页返回 200。
- 新增[维护测试](../tests/int/maintenance.int.spec.ts)守住单 worker 配置，并更新[路由与存储](subsystems.md#路由与存储)和本条记录。[快速检查](#快速检查)通过 4 个文件共 45 项，维护测试 ESLint 和 TypeScript 检查均退出 0。在 `tmp/` 的隔离副本中去掉 `cpus: 1` 后，目标用例失败。没有重跑浏览器、Worker 本地预览或全量集成测试。

### 2026-12-16 经验台账与自动守护

本次任务由当前会话负责，范围见[项目交接](../project-context.md)。基于 `main` 的 `feab339` 和接手时的未提交改动，环境为 macOS arm64、Node.js 26.14.0、pnpm 11.29.1、Vitest 4.0.18。目标是把已发生的错误转成可复查的条目和自动检查。未改业务代码。

- 在[经验台账](#经验台账)登记 5 条记录：登录锁并发覆盖、会员笔记存储范围检查缺口、初始化链路误导、文档链接漂移和上一轮临时文件遗留。每条写明触发与根因、动作、守护用例、失效条件和证据。[复盘与更新](#复盘与更新)规定新错误如何查重、补守护和退役。
- 新增[维护测试](../tests/int/maintenance.int.spec.ts)，检查本地文档链接与锚点可达；台账每条都有真实存在的守护用例且列入[快速检查](#快速检查)；首次运行说明保持 `pnpm migrate && pnpm seed && pnpm dev` 链路和[初始化失败](#初始化失败)入口；[维护入口](../AGENTS.md)保留台账链接、复盘链接和 `tmp/` 清理要求。维护测试已加入快速检查。
- [快速检查](#快速检查)运行 4 个文件共 44 项，全部通过：阅读 29、写入 8、登录 3、维护 4。维护测试文件 ESLint 和 TypeScript 检查均退出 0。[扩大检查](#扩大检查范围)的本机命令通过 15 个文件 165 项。
- 在根目录 `tmp/` 下的隔离副本验证守护是否有效。基线通过，退出 0。分别把文档锚点改错、把台账里的守护用例名改掉、把维护测试从快速检查的测试命令移到只有 ESLint 的命令、拆开首次运行的三条命令、删除入口的 `tmp/` 清理要求，目标断言均失败，退出 1。第一次删测试命令时维护测试仍通过，原因是 ESLint 命令也含该文件路径；已改为只核对 `test:int` 命令行，再测退出 1。恢复后副本通过，退出 0。原工作区的文件没有参与改动，副本和日志已清理。没有运行创作、媒体、浏览器、Worker 或线上检查。

### 2026-12-16 初始化与目录复查

在 `main` 的 `feab339` 和未提交改动上维护文档。现场记录显示迁移输出 `Done.` 后，初始化因缺少 `PAYLOAD_SECRET` 退出 1。已将[首次运行](../README.md#本地运行)改成迁移和初始化成功后才启动，并补充[恢复步骤](#初始化失败)。

- 在 macOS、Node.js 26.14.0 的临时副本中，用已有依赖执行 [package.json](../package.json) 的 `migrate` 和 `seed` 脚本。迁移成功后，分别取消本地模式、去掉密钥、设置过短的样例密码。三次初始化均退出 1，数据库里仍有 0 个账号、0 个知识库。[就绪检查](../src/lib/account-api.ts)中的查询此时已能执行。
- 按首次运行说明导出变量后，初始化和重复初始化均退出 0。两次查询临时库，均有 6 个账号和 8 个知识库。第二次识别到已有媒体探针。另用模拟命令确认迁移或初始化失败时不会执行 `pnpm dev`。原工作区的数据库没有参与复查。
- 对照调用方补全[目录规则](subsystems.md#发现与阅读)。复查命令为 `pnpm run test:int tests/int/access.int.spec.ts tests/int/discovery.int.spec.ts tests/int/write-api.int.spec.ts tests/int/loginAttempts.int.spec.ts`。修改前后均通过 49 项。目录测试模拟了 `listBases` 和匿名身份。创作者页面、站点地图和不同读者的卡片只核对了源码，未启动网站或运行浏览器测试。

### 2026-12-16 重建维护入口

本次任务由当前会话负责，范围和工作区见[项目交接](../project-context.md)。基于 `main` 的 `feab33999bd5e863b7c39cc7781ec6ff9de451ae` 和接手时的本地改动。环境为 macOS arm64、Node.js 26.14.0、pnpm 11.29.1、Vitest 4.0.18。

- 起点是清空旧文档后的工作区。快速检查中的三个测试文件原有 39 项，全部通过。写入测试只核对默认公开笔记。阅读端依赖已保存的阅读范围，因此补一项核对会员笔记回执和存储的测试，沿用现有测试入口。业务代码未改。
- 上述反例是隔离实验。首次在副本内运行 pnpm 触发依赖安装并退出 1，未进入断言。清理后改从根目录指定 `--root`。正常版本 8 项通过，改错后 7 项通过、目标断言失败，恢复后 8 项通过。三次退出码依次为 0、1、0。已清理临时脚本和副本。
- [快速检查](#快速检查)通过 40 项，其中阅读 29、写入 8、登录 3。单文件 ESLint 和 TypeScript 检查均退出 0。[扩大检查](#扩大检查范围)的本机命令通过 14 个文件的 161 项，包含这 40 项。没有运行创作和媒体两个文件、全量构建、浏览器、Worker 或线上检查。
- 独立只读复核从 `AGENTS.md` 找到了会员笔记的实现、测试、反例、恢复步骤和维护记录，并核对了正常和错误写入的预期。根据复核结果查证并补清了笔记时间检查、评论错误码、子站重试权限和浏览器测试前提。复核没有执行测试，运行结果来自本机命令。
- `git hash-object` 得到写入测试改前 `65fd65ab6bb746b41d638944867f56d8f5f9f11b`，改后 `d8176a2dca60be4ea9733aaba89d325337662832`。写入路由为 `33123fb5e137bb108f3246f36863950935f16ad3`，阅读实现为 `98e20a827ac2396731bc54ac2a66abd8d4a3b66d`。输入变了就重新核对，不能沿用本次结论。
