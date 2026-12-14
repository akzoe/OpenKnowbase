# OpenKnowbase 验收记录

2026 年 12 月 14 日。原站以当日工作区为准，包含未提交变动。源仓库基线为 `1ec49259`，OpenKnowbase 基线为 `32a135a3`。本次使用工作区快照验收，不依赖 Git 提交。

## 环境与复现

在 OpenKnowbase 根目录执行 `bash scripts/wf-ubuntu.sh ci`。入口核验 SSH 目标，打包白名单内的源码和依赖清单，将归档传到 Ubuntu 的全新目录并核对 SHA-256。归档包含文件的时间信息，重新打包时散列可能变化。

| 项目 | 实际环境 |
| --- | --- |
| 执行位置 | `wf-ubuntu`，Docker，非 root 用户。应用 CI 容器仅有回环网络 |
| 依赖 | Node.js 24.23.0，pnpm 11.29.1，冻结锁文件安装 |
| 应用 | Next.js 16.4.6，Payload 3.96.0，Wrangler 本地 D1 和 R2 |
| 浏览器 | Playwright 1.63.0 指定 1.60.0 镜像中的 Chromium 148.0.7778.96，Noto CJK 字体 |
| 测试数据 | 6 个账户，4 位创作者，8 个知识库，8 篇公开笔记和 16 篇订阅笔记 |

### 首轮回归

`run.3RxO7hdN` 通过 125 项 Vitest 测试、20 次 HTTP 请求和 12 条 Chromium 流程。该轮另在断网容器中用 OpenNext 1.20.1 成功生成 Worker 入口。它早于头像、分类、举报和发现事件的补充实现。

### Node 生产模式验收

Ubuntu 的 CI 目录为 `run.YEpKYyFE`，独立预览目录为 `run.5L3GiNru`。两份输入归档的 SHA-256 均为 `e4bc8be606bf0eb645203991d1cf09c162720df845902e59f95f16cc62e1fefb`。文档及截图不在构建输入白名单内。CI 和预览使用各自独立的存储与随机登录密码。

| 检查 | 结果 |
| --- | --- |
| 数据准备 | 4 次迁移完成。预览中有 6 个测试账户和 8 个已上架知识库 |
| 静态检查 | TypeScript 通过。ESLint 零错误，模板初始迁移有 4 个未使用参数警告 |
| Vitest | 12 个文件共 144 项通过，包括 13 项交易测试、22 项笔记访问测试和 9 项发现页测试 |
| Next.js 生产构建 | Webpack 完成编译及类型检查，生成 57 个静态页面。构建显示编译警告但未给出具体条目 |
| HTTP | 57 次请求通过。覆盖站点地图、健康检查、未登录响应、创作者别名、旧 `.html` 链接、法律文档、重定向、21 个退役 API 的 34 组方法与路径，以及 5 条已停用页面路径 |
| Playwright | 使用一个测试进程依次执行 15 条 Chromium 流程，全部通过，总耗时约 1.1 分钟 |

### 浏览器证据

[桌面首页](previews/home-desktop.png) · [手机首页](previews/home-mobile.png) · [知识库和订阅入口](previews/kb-profile.png)

| 场景 | 条数 | 关键断言 |
| --- | ---: | --- |
| 账户与头像 | 2 | 登录后返回书架，保存资料并退出。头像可上传、刷新后读取和移除，未登录者无法获取 |
| 创作与后台 | 3 | 读者不能进入运营页面。创作者保存草稿并送审，审核通过后需主动开售。分类变更要求理由，重复名称被拒绝 |
| 交易与阅读 | 3 | 读者与游客分别完成模拟下单和阅读。退款后两者都失去相应权限，取消未支付订单不发放权限 |
| 发现与手机布局 | 4 | 分类、排序、搜索、作者页和公开笔记可用。会员正文未出现在游客页面或公开响应中。375 像素视口可进入结账且无横向溢出 |
| 运营限制 | 1 | 强制停售阻止新订单，已购者继续阅读。创作者在解除停售后可以重新上架。另行限制阅读会遮蔽正文，解除后原权利恢复 |
| 子站 | 1 | 创建、添加首页、发布、公开访问、下线后不可访问 |
| 恢复账户 | 1 | 预览专用号码完成模拟验证，在新的浏览器会话中登录 |

### 独立预览复查

Docker 端口映射为 `3451/tcp -> 127.0.0.1:3451`。Ubuntu 主机请求 `/api/health/ready` 返回 `{"status":"ready"}`。通过应用容器的 HTTP 接口取回目录，确认 4 位创作者、8 个知识库和 24 篇笔记。以未登录身份逐一读取 24 个笔记地址，其中 8 篇返回正文，16 篇返回 `locked_preview` 且没有 `content` 字段。站点地图包含 8 条笔记地址。未登录访问订单列表、账户头像和管理员举报列表均返回 401。

### Worker 兼容性与复验

最初 OpenNext 能生成 Worker，但启动后就绪检查和发现接口都返回 500。Next.js 16.4.6 在初始化时读取 `server/preview-props.json`，OpenNext 1.20.1 的内联清单规则漏掉了这个文件。补入后，缓存处理器仍继续执行动态模块加载，导致请求失败。第二处修正使安装完两个 OpenNext 处理器的函数立即返回。两处变动均由 [pnpm 补丁](../patches/@opennextjs__cloudflare@1.20.1.patch)管理，安装时校验补丁哈希。

最终 CI 目录 `run.VqUGdKUf` 与 Worker 目录 `run.jb7IABZL` 的输入逐文件相同，归档 SHA-256 均为 `2bb5702a155a4a14aeef9679d4abd043ee3a3afc25e0b35bccf0df66a0915a7f`。独立 Node 预览继续使用前一份归档。已在 Ubuntu 逐文件比对，应用源码、静态资源、测试、种子数据、Next.js 和 Wrangler 配置均与最终验收版本相同。差异集中在 OpenNext 构建补丁、依赖锁定和验收脚本。

从锁文件重新安装并构建镜像 `local/openknowbase:bc0b8245f7b0547e6260` 后，两项命令均以退出码 0 结束。

- `bash scripts/wf-ubuntu.sh ci` 再次通过 144 项 Vitest 测试、57 次 HTTP 检查和 15 条浏览器流程。浏览器阶段约 1.2 分钟。三张截图与上一次验收逐字节一致。
- `bash scripts/wf-ubuntu.sh worker` 完成 OpenNext 打包，使用 Wrangler 4.116.0 启动本地 Worker。D1、R2 和静态资源均为本地绑定。`/api/health/ready`、`/api/discovery`、按“城市观察笔记”搜索及 `/` 全部返回 HTTP 200。脚本同时校验就绪状态、非空分类和列表、目标书名和首页 HTML。

断网环境下 Wrangler 无法从外部获取 `Request.cf` 元数据，使用了默认值。构建还提示兼容日期较早、部分依赖使用动态求值、Payload 未配置邮件适配器。上述四项 Worker 检查未覆盖真实边缘网络、线上配额、邮件和云端写入。

### Cloudflare 生产部署（2026-12-14 19 时）

应用户要求在尾号 `492c` 的 Cloudflare 账号新建独立站点，原账号（尾号 `4c9d`）的 D1 与站点未被触碰。操作均在 Mac 上用已登录的 Wrangler 4.116.0 完成，构建仍来自 Ubuntu 离线容器。

| 步骤 | 结果 |
| --- | --- |
| 新建资源 | D1 `openknowbase`（`9354243f-a69c-41d4-ae22-0e26b683ba54`，APAC）与 R2 `openknowbase`（apac）。原账号同名资源不存在于新账号 |
| 数据库初始化 | 从迁移源码提取 124 条 SQL，先在 Ubuntu 临时本地 D1 验证，再用 `wrangler d1 execute --file` 导入远程。执行后 4 条迁移记录、10 个触发器、`PRAGMA foreign_key_check` 无异常，`users` 与 `knowledge_bases` 均为 0 行，未导入任何测试数据 |
| 打包 | Ubuntu 无网容器生成 `.open-next`。因构建产物内的二进制模块导入使用容器绝对路径 `/work/...`，在 Mac 上将 3 处导入重写为相对路径，并用 dry-run 验证产物等价（wasm/字体文件名按内容哈希一致）。脚本固化在 `scripts/release-cloudflare.sh` |
| 上传 | `Total Upload: 22120 KiB / gzip: 4818 KiB`（4.71 MiB），Worker 启动 13–24ms，112 个静态资源全部上传。付费套餐才允许超过 3 MiB，本次账号上传成功 |
| 版本 | 首版 `b467154e-…`，最终版 `706e9d9e-…`（增加 `OKB_SITE_URL`）。`PAYLOAD_SECRET` 为随机生成的新密钥，通过 `--secrets-file` 上传，未出现在日志 |

线上验证（<https://openknowbase.djs6pmk9pd.workers.dev>）：

- `/api/health/ready` 200 `{"status":"ready"}`，`/api/health/live` 200，`/api/v1/health` 200。
- `/` 200 且标题正确，`/login`、`/legal/terms`、`/sitemap.xml` 均 200。
- `/api/discovery` 200 且目录为空（生产库无任何种子内容）。
- 未登录 `/api/orders` 返回 401。
- `/admin/create-first-user` 200 且渲染“Create first user”，等待受信任人员创建首个管理员。

限制：未执行真实支付/短信接入，未做线上端到端交易测试（无测试数据属预期），未绑定自定义域名，未配置邮件适配器。生产注册需要真实短信或替代验证方案才能对公众开放。

### 管理后台重设计（2026-12-14 晚）

应用户要求将运营工作台和 Payload CMS 后台统一重设计为现代 SaaS 风格：冷色浅灰内容区、深色侧栏、靛蓝主色，与前台的暖纸书卷气明确区分。改动仅限 `src/app/(frontend)/admin/` 与 `src/app/(payload)/custom.scss`、`src/payload.config.ts` 的 admin 配置，未触碰前台、业务逻辑与数据结构。

CI 目录 `run.NJmAHnMf`，输入归档 SHA-256 `66e1330f…`，`bash scripts/wf-ubuntu.sh ci` 以退出码 0 完成：148 项 Vitest 通过（4 项跳过）、TypeScript 与 ESLint 零错误、57 次 HTTP 检查通过、15 条 Chromium 流程全部通过（含管理后台入口、退款、强制停售、限制阅读等运营流程），证明重设计未破坏既有语义与功能。

视觉复查在独立预览（`okb-preview-20261214`）上用无头 Chromium 以 2 倍缩放截图核对，证据存于 [admin-redesign](previews/admin-redesign/)：

| 检查 | 结果 |
| --- | --- |
| 运营工作台桌面端 | 深色侧栏、状态 pill 徽章（已支付绿/申请中琥珀/已发布蓝）、危险操作红色按钮与红色 disclosure 摘要（全额退款、停用账户、强制停售、限制阅读），通过类操作保持靛蓝中性 |
| 审计记录 | 时间戳渲染为普通 muted 文本而非徽章（修正项） |
| 折叠标记 | `<details>` 补绘 chevron，展开时旋转，危险摘要自动继承红色 |
| 内容区 | slate 面板包裹，375 像素视口四个页面横向溢出均为 0，侧栏在移动端变为横向导航条 |
| Payload 后台 | slate 中性色标尺、靛蓝主按钮、侧栏浅灰底色与悬停态、登录页品牌字标 OpenKnowbase/后台（原 Payload 图形以 CSS 折叠，保留 fill 兜底色），浏览器标题后缀「· OpenKnowbase 后台」 |

## 如何解读验收范围

- 路由清单把四个独立法律地址合并为一个动态模式。验收脚本核对 25 个页面模式，并逐页检查四份文档的 HTTP 状态和标题。动态路由存在不能证明所有参数组合都有效。
- Vitest 包括真实本地 D1、内存 SQLite、模拟的 Payload 或身份适配器，以及纯规则测试。不同层级分别检验订单幂等、并发续期、撤权、草稿隔离、版本审核、账户权限和子站发布。
- 浏览器测试访问生产模式运行的 Next.js，真实执行表单、跳转与会话操作。手机布局检查使用窄屏 Chromium。尚未进行真机、Safari、Firefox 或大数据量性能验收。
- 沙盒仅使用本次生成的内容与账户。真实支付、短信、第三方回调、云端数据迁移和生产发布均未执行。旧接口的替代方式及未覆盖项见[迁移对照](api-migration.md)。

### Payload R2 插件复用试点（2026-12-14 深夜；定稿 2026-12-15 凌晨）

按 [复用计划](../plans/payload-cloudflare-reuse.plan.md) 冻结输入并实证。应用基线仍为 `32a135a3` 加既有未提交改动；上游模板固定在 payload 仓库 `48a3c85af8976405721a09a51a83c0fc01772e37`。证据分为静态、Node、本地 workerd 与 wf-ubuntu 容器四层，不混用。

| 输入 | 记录 |
| --- | --- |
| 应用依赖 | payload 3.96.0，@payloadcms/storage-r2 3.96.0（精确锁定 payload 3.96.0），next 16.4.6，wrangler 4.116.0，Node 24.23.0，pnpm 11.29.1 |
| 模板依赖 | payload 4.0.0-beta.14，@payloadcms/storage-r2 4.0.0-beta.14，next 16.5.0，wrangler 4.168.0，workerd 1.20261123.1。模板比应用高一整个大版本，v4 把存储适配器从 `plugins` 挪到顶层 `storage` 数组 |
| 模板修订与构件一致性的搁置 | 上游模板历史不存在 payload 3.96.x 修订：最后一个 3.x 固定版本是 `94372c8ed12f`（2026-11-12，payload 3.82.1），随后 `911587c21962`（2026-11-13）直接跳到 4.0.0-beta.9。找不到与应用构件一致的模板修订，按计划 §3 对“同构件对比”记为搁置（hold）；模板只作为跨版本兼容性对照，不证明同版本行为 |
| 应用构建输入 | 基线归档 SHA-256 `edafb13b…`；最终候选 Source SHA-256 `e06adf859ebeaf3bd16a63b68adeda30060488fc4b70344a695ac3900505a68c`（ci 与 worker 相同） |
| 候选构建文件 | `scripts/seed.ts` `65cd78b4…`，`scripts/wf-worker.sh` `814a2546…`，`scripts/probe-r2-upload.mjs` `ca7cd09e…`，`tests/int/media.int.spec.ts` `8b1da9cd…` |
| 锁文件与补丁 | 沿用基线：`pnpm-lock.yaml` `676b4188…`，`pnpm-workspace.yaml` `460b277a…`，OpenNext 补丁 `7ad4deba…`，`package.json` `81d31018…`，`Dockerfile.wf` `3cb66473…` |
| 生成文件复核 | 重跑 `generate:types` 后 `src/payload-types.ts` 字节不变；重跑 `generate:importmap` 的条目与基线一致，仅引号和换行格式不同（既有生成器与工作树格式差异），已恢复原文件，无新增生成漂移 |

决策矩阵（1A 产品与 1B 平台调查，只读，同一修订）：

| 候选 | 结论 | 理由 |
| --- | --- | --- |
| `@payloadcms/storage-r2` | **直接使用，不加包装** | 应用已注册；只缺可重复的配置说明与测试。删除要迁移 `_objectkey`，且 Workerd 上禁用后上传直接报错，没有磁盘回退 |
| `@payloadcms/plugin-seo` | 保留现状 | 页面元数据由阅读权限状态计算，不由编辑字段驱动 |
| `@payloadcms/plugin-redirects` | 保留现状 | 退役路径是静态契约，CMS 重定向增加运行时查库和写入面 |
| `@payloadcms/plugin-search` | 保留现状 | 目录搜索是内存子串过滤；插件每次内容写入额外同步一张表 |
| 电商、多租户、表单、嵌套文档、导入导出 | 拒绝 | 模型不匹配；商店是限期授权，子站是版本化站点构建器 |

试点契约：

- 消费者一：官方模板，payload v4 `storage` 数组注册，媒体读取公开。消费者二：OpenKnowbase，payload v3 `plugins` 注册，媒体读取走 `privateAccess`（仅管理员），所有产品写入仍被拒绝。
- 公共输入：R2 bucket 绑定、精确匹配 Payload 版本的 `@payloadcms/storage-r2`、`media` 上传集合配置与访问规则。独立沙箱使用自己的 D1、R2 与端口。
- 写入方与结构：插件独占 `media` 表与 R2 对象（含 `_objectkey` 列）。OpenKnowbase 仅由测试种子 `scripts/seed.ts` 经 Local API `overrideAccess` 写入一行 `seed-probe-pixel.png` 及其对象；不新增包装包、不改变订单、授权、认证与审计的写入方。
- 有效结果：上传生成行与对象，文件端点返回相同字节；重名自动加 `-1` 后缀；删除同时移除行与对象；重启后仍可读取；访问规则拒绝未授权读取；被拒写入不留下行或对象。
- 拒绝范围：其他插件与头像路径（头像继续由 `src/lib/avatar.ts` 直写 R2）。
- 回滚：恢复基线脚本与测试即可，无需数据库迁移；插件注册沿用基线。删除插件需另做去掉 `_objectkey` 的迁移并移除夹具、测试与冒烟断言。

实测记录：

| 检查 | 层级 | 结果 | 证据 |
| --- | --- | --- | --- |
| 模板有效对照 | 本地 wrangler 4.168.0（workerd 1.20261123.1），独立副本与状态，端口 3461 | 通过 | 已知 PNG 与 alt 上传 201，行 `pixel.png`，R2 对象 1 个；管理员取回 200 且 70 字节逐字节相同；再传自动改名 `pixel-1.png`（行 2、对象 2）；删除第二行后行 1、对象 1。冷启动持久性由新鲜启用副本单独证明：杀进程冷重启后首页 GET `/` 200 且标题为 `Payload Blank Template`、`/admin` 200、`/api/media/file/cold.png` 200 且与上传字节逐字节相同 |
| 模板失败对照 | 本地 wrangler 4.168.0（workerd 1.20261123.1），独立副本 `storage: []`，端口 3462 | 通过（预期失败） | 上传返回 500，错误 `EPERM mkdir /bundle/media`；R2 无产品 bucket，零对象零行 |
| 模板恢复对照 | 同一失败副本重建并重新启用 `storage` | 通过 | 探针上传 201、取回逐字节相同、游客读 200（模板公开规则）；杀进程冷启动重启后 `--expect-existing` 取回 200；D1 两行 `probe-restored.png`、`probe-restored-2.png` |
| 模板原生测试 | 模板副本本地 | 部分通过 | Vitest `test:int` 1/1 通过（需注入 PAYLOAD_SECRET）；Playwright `test:e2e` 3/4 通过，`/admin/collections/users` 一条因模板自身断言不接受 `?limit=10` 重定向而确定性失败。该失败与存储插件无关，标为模板自身问题 |
| 应用媒体夹具（Node） | `tests/int/media.int.spec.ts`，真实本地 D1/R2 | 3 项通过，连续运行两次均通过 | `overrideAccess` 写入行和字节；重名后缀为精确 `vitest-dupe-1.png`；删除同时删除对象和行；用户态写入抛错且不产生对象；非管理员读取被拒；运行前清理遗留行与对象 |
| 应用访问拒绝 | wrangler 4.116.0（workerd 1.20260730.1，容器） | 通过 | 管理员读 200；读者与游客读文件均精确 403；读者与游客的集合 GET `/api/media` 均 403；管理员、读者、游客的 multipart 创建均 403；管理员、读者、游客的 PATCH 与 DELETE 均 403；行数保持 1 且 R2 对象数保持 1 |
| 应用授权读取与登录 | wrangler 4.116.0（workerd 1.20260730.1，容器） | 通过 | 管理员和读者经 `/api/auth/login` 返回 200 并设置 cookie；游客公开笔记完整；未授权读者订阅笔记 `locked_preview` 无正文；向一次性状态注入授权行后同一读者变为 `full`（仅证明授权读取路径） |
| 冒烟可重复性 | wrangler 4.116.0（workerd 1.20260730.1，容器），同一状态复跑 | 通过 | 复跑仍通过；授权引用每轮唯一，结束时在 `finally` 中写 `revoked_at` 撤销（授权表受不可变触发器保护）；笔记查询限定在一本在售未限制书；重启演练动态读取笔记 id |
| 重启演练 | wrangler 4.116.0（workerd 1.20260730.1，容器） | 通过 | 杀进程后同一持久状态重启：管理员读探针 200 且字节一致，游客 403，首页 200 且含种子标题，游客订阅笔记仍为 `locked_preview` 且无正文 |
| 回滚演练 | 本地 wrangler 4.116.0（workerd 1.20260730.1），同一持久状态 | 通过 | 在已有夹具行与对象的候选状态上恢复基线 `scripts/seed.ts` 与 `scripts/wf-worker.sh`，重跑基线种子（核对 6 个账号与 8 个知识库，夹具行保留），重启 Worker 后校验：管理员取回探针 200 且字节一致，首页 200 且含标题，`/api/discovery` 200，公开笔记 200 含正文；恢复候选文件后候选种子报告“媒体探针已存在” |
| 物质回放（基线） | wf-ubuntu 容器，基线应用树 `run.LF0ve5XF` 叠加带 SHA-256 核验的最终候选种子与冒烟脚本 | 通过，退出 0 | `REPLAYX baseline-app+final-tests exit=0`：扩展冒烟（登录、字节、全部 403 拒绝、双重计数、授权读取）与重启演练全部通过，证明试点差异只在测试设施 |
| 物质回放（候选） | wf-ubuntu 容器，最终候选树 `run.lez33tF5` 加同一哈希核验脚本 | 通过，退出 0 | `REPLAYX final-candidate exit=0`：结果可从保留树独立复现；重放日志中 wrangler 关闭期的 esbuild deadlock 只出现在冒烟全部通过之后、重启演练之前，且不影响退出码与重启演练通过，判定为关闭期噪音 |
| 应用 CI（最终） | wf-ubuntu `run.BYfRsBHe`，显式退出 0 | 通过 | 15 个 Vitest 文件 159 项通过（基线 14 文件 156 项）；ESLint 0 错误 4 条既有警告；TypeScript 通过；Next.js 生产构建通过；57 次 HTTP 请求通过；15 条 Chromium 流程通过 |
| 应用 Worker（最终） | wf-ubuntu `run.lez33tF5`，显式退出 0 | 通过 | 扩展冒烟全部通过（登录、存取权限、集合读取拒绝、创建/更新/删除对管理员/读者/游客均精确 403、拒绝写入双计数、阅读规则、授权读取）及重启演练；Source SHA 与 CI 相同 |
| 基线对照 | wf-ubuntu `run.LF0ve5XF`（ci）、`run.ow991rnS`（worker） | 通过 | 基线退出码 0：156 项 Vitest、57 HTTP、15 Chromium 及原有四项 Worker 冒烟 |
| 种子夹具兼容回放 | wf-ubuntu | 通过 | 旧 Worker 脚本配原种子、旧脚本配新种子两种回放均退出码 0（早期兼容回放，仅证明夹具不干扰既有四项断言） |

未验证路径与缺口：

- Worker 内交易写入不可测：`src/lib/commerce.ts` 的 `sandboxEnabled()` 在 workerd 明确关闭，断言只证明授权读取，不证明下单、支付和退款写入。这些写入仍由 Node CI 的交易测试覆盖。交易写入缺口不在本次试点内补测。
- 模板构件一致性被搁置（见输入表）：模板结果只算跨版本兼容性参考，跨产品复用不成立，需第二个真实产品按食谱独立验证。
- 模板 e2e 的集合列表视图用例确定性失败是模板自身断言问题；模板没有跑生产部署、远程 D1/R2 或边缘验证。
- 本地 Worker 证据只覆盖本地 workerd，不含边缘网络、配额、真实 R2 线上桶或部署。构建产物体积对比未测量，标为未知；未新增依赖，构建输入只增加测试与脚本。
- 头像路径仍直接写 R2（`src/lib/avatar.ts`），回归由既有头像 Playwright/单测覆盖，本次未改。
- 预览占位：候选种子在所有本地种子流程（含未来预览重建）都会生成一行管理员可见的 `seed-probe-pixel.png` 及其对象；当前运行的预览容器 `okb-preview-20261214` 未重启，其数据不变。
- 环境偏差：模板在 Mac 用 pnpm 12.3.4 安装，因为 pnpm 11.29.1 对模板的 `pnpm.onlyBuiltDependencies` 报 `ERR_PNPM_IGNORED_BUILDS`；应用验证仍用固定 pnpm 11.29.1。模板原因未查明，标为未知。
- 回滚不会自动删除已有夹具行与对象；它们仅管理员可见。`privateAccess` 禁止一切写入，管理界面也不能删除该行；如需移除，用一次性的 Local API 脚本（`overrideAccess: true`）删除文档，插件会同时删除对象，或者保留该行。
