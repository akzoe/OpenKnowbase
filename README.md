# OpenKnowbase · 每个人的随身知识库

读者可以按主题查找知识库、试读公开笔记、购买 30 天或 365 天阅读权。到期后需要手动续购。创作者可以编辑笔记、提交商品版本，在审核通过后单独上架。运营人员可以处理申请、审核、停售、阅读限制和退款。

项目沿用 OpenKnowbase 的 Next.js 16 App Router、Payload 3、Cloudflare D1 和 R2。原站的页面清单和业务规则来自 `www.360know.com-NEXTJS` 的工作区。预览使用独立生成的中文样例数据，不连接旧站 Supabase，也不导入真实用户或交易。

[验收记录](docs/verification.md)列出实测结果和浏览器截图。[接口对照](docs/api-migration.md)逐项列明 89 条源站 API 路径的去向和差异。旧站 UUID 与新站整数编号之间没有自动映射，保留网址格式不意味着旧内容链接已指向相应记录。

## 在 wf-ubuntu 上验收

从仓库根目录运行。Mac 负责核验 SSH 目标并传输工作区源码。Ubuntu 主机准备依赖缓存和中文字体，依赖安装、数据库迁移、构建、测试和预览都在 `wf-ubuntu` 的 Docker 容器里执行。

```bash
bash scripts/wf-ubuntu.sh check
bash scripts/wf-ubuntu.sh ci
bash scripts/wf-ubuntu.sh worker
```

`check` 检查迁移、种子数据、Lint、TypeScript 和 Vitest。`ci` 还会运行 Next.js 生产构建，核对构建清单中的 25 个路由模式，用 4 个实际法律文档地址补齐原站 28 个页面入口，检查 HTTP 响应，再用 Chromium 执行跨角色流程。每次运行都会传输新的源码快照，包含白名单内未提交且未忽略的源码变动。不会上传本机的 `.env`、`.wrangler`、`.next` 或 `node_modules`。

`worker` 单独用 OpenNext 构建，在无外网容器内用 Wrangler 启动本地 Worker，检查就绪状态、首页和发现接口。它不发布到 Cloudflare。Next.js 16.4.6 配合 OpenNext 1.20.1 需要[两个适配器修正](patches/@opennextjs__cloudflare@1.20.1.patch)，分别处理预览配置清单和缓存处理器加载。pnpm 在安装时按锁文件应用补丁。升级任一依赖后，请核对上游是否已修复，并重跑 `worker` 验证真实请求。

## 访问预览

已有预览时只需运行第二条命令。保持转发终端开启，在浏览器打开 [OpenKnowbase](http://127.0.0.1:3451)。按 Ctrl+C 可关闭本机转发。

```bash
bash scripts/wf-ubuntu.sh preview
bash scripts/wf-ubuntu.sh tunnel
```

预览只绑定 Ubuntu 的回环地址。`bash scripts/wf-ubuntu.sh logs` 查看日志。`bash scripts/wf-ubuntu.sh stop` 停止预览并丢弃容器内的测试数据。更新预览前请先确认这些数据可以丢弃，再停止旧容器并重新启动。

在另一个终端运行 `bash scripts/wf-ubuntu.sh login` 查看当前容器生成的临时登录密码。下表中的账号共用该密码。

| 角色 | 预览手机号 | 可体验的操作 |
| --- | --- | --- |
| 读者 | `13800000003` | 搜索“城市观察笔记”，试读、下单、回到书架继续阅读 |
| 创作者 | `13800000002` | 创建知识库、编辑笔记、提交版本、上架与停售 |
| 管理员 | `13800000001` | 审核申请和商品版本，管理知识库、订单和退款 |

预览包含 6 个账户，其中 4 位创作者共发布 8 个知识库、24 篇笔记。可从《城市观察笔记》试读第一篇，打开第二篇后体验锁定提示和模拟付款。30 天为 19.90 元，365 天为 129 元。退款后再次打开笔记，可以核对授权是否已撤销。

游客查询订单需要原浏览器里的订单凭证和下单手机号。预览的短信模拟流程仅限 `13800000099`。该号码供所有预览者共用，验证码保存在当前进程中，五分钟后过期。不要输入真实的个人信息或常用密码。请保持浏览器地址为 `http://127.0.0.1:3451`，避免同源检查拒绝写入。

## 数据与权限

- `src/collections` 定义 Payload 用户、媒体、知识库、商品版本、笔记、订单、授权、最近阅读与审计事件。通用集合接口限制写入。面向读者和创作者的操作由服务端校验身份、角色和归属。
- `src/lib/catalog.ts` 与阅读页控制正文交付。停售影响新购买，阅读限制影响已有授权。草稿不会决定售价或阅读权限。
- `src/lib/commerce.ts` 用 D1 批处理保存订单快照、发放限期授权、撤销授权并记录审计事件。金额以人民币分保存。访客凭证只关联单笔订单，不提供账户会话。
- `/admin` 保留 Payload 管理入口。运营页面使用 `/admin/orders`、`/admin/users`、`/admin/kbs` 和 `/admin/content-review`。
- 子站通过 `/api/v1/subsites` 管理成员、页面、导航、展示位和发布版本，公开访问走 `/api/v1/public/subsites/[slug]`。每站当前状态限制为 1.9 MB。子站订单查询依赖已有归属记录，结账流程没有自动写入归属。
- 头像仅限本人读取，预览使用 Wrangler 的本地 R2。自助注销会先删除头像再匿名化账户，两步分属 R2 和 D1。如果第二步失败，账户仍在，但头像可能已经移除。
- `src/migrations` 包括模板的初始迁移与业务迁移。既有用户默认获得读者角色。迁移现有环境前需要另行核对管理员、手机号和标识映射。请勿用预览种子脚本初始化生产管理员。

## 极简写入 API

设置 `OKB_API_KEY` 后可使用 `/api/v1/integration`，用 `x-api-key` 请求头创建读者账户、在已有知识库下新增笔记、给笔记写评论。接口不开 CORS，也不复用浏览器会话，只适合服务端脚本调用。字段、示例和返回的可见性判断见[极简写入 API](docs/integration-api.md)。

未配置密钥时接口返回 `503`；`role` 固定为 `reader`，知识库上架、审核和评论展示仍需在现有流程中处理。

## 环境边界

`OKB_LOCAL=1` 让应用和 CLI 使用 Wrangler 本地绑定。`OKB_SANDBOX=1` 只在本地预览中开启模拟交易。`PAYLOAD_SECRET` 和 `OKB_SEED_PASSWORD` 由容器按次生成。`OKB_SITE_URL` 指定可信站点地址，用于站点地图和请求来源检查。

沙盒交易不发起真实扣款或原路退款。真实支付渠道与回调、短信、验证码服务、对账和维护任务、生产数据转换及 Cloudflare 上线均需单独接入和验收。请在正式发布前审核法律文案并核定站点信息。不要把本地沙盒开关、测试账号或登录凭据带入生产环境。Next.js 生产模式的 Docker 预览只能证明 Node 环境的运行结果。
