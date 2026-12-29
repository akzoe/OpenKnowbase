# OpenKnowbase HTTP API v2

从 `GET /api/v2` 获取运行中注册的 HTTP 方法和路径。下文路径省略 `/api/v2`。先按[本地运行](../README.md#本地运行)启动应用，再在同源网页中试读。

```js
const result = await fetch('/api/v2/discovery?q=City').then(r => r.json())
if (result.error) throw new Error(result.error.message)
const sample = result.data.knowledgeBases.find(book => book.publicNote)?.publicNote
if (sample) console.log(await fetch('/api/v2/notes/' + sample.id).then(r => r.json()))
```

[Next 入口](../src/app/api/v2/[[...path]]/route.ts)把请求交给 [Hono](../src/packages/http/index.ts)。既有 URL 和响应格式继续可用。第三方登录跳转和回调沿用 [OAuth 路由](social.md)，支付通知和内部补偿保留[专用入口](payments.md)。Payload 后台、文件地址和已停用的接口不变。

## 调用约定

- 登录由服务器设置会话 Cookie。同源浏览器发送写请求时自动携带 `Origin`。服务端调用需保留会话并发送配置的站点来源。只有脚本接口 `/write` 用独立密钥。普通请求不能用密钥代替用户或管理员登录。
- 请求体用 `application/json`，头像上传用 `multipart/form-data`。请求总上限 6 MiB，具体操作另有限制。JSON 响应为 `{ data, error, meta: { requestId } }`。成功时 `error` 为空，失败时 `data` 为空，错误含 `code` 和 `message`。可传 `x-request-id`，以回传值为准。头像读取成功返回图片，发现事件成功返回 204。
- 错误码见[响应映射](../src/packages/http/lib/http.ts)。写入结果未知时先查原记录。不要盲目重试付款、退款或发布。
- 主站 ID 为正整数，子站和工单使用 UUID。金额默认按人民币分传递。旧管理订单列表 `GET /admin/orders` 的 `amount` 和汇总仍用元，对账按各币种最小单位。分页从 1 开始。

## 发现与阅读

| 方法和路径 | 参数与结果 |
| --- | --- |
| GET /health/live、/health/ready | 存活和数据库就绪 |
| GET /legal、/legal/:section | 协议版本、目录或指定文档 |
| GET /discovery | 可传 q、category、sort、page，返回分类、累计目录和 hasMore |
| POST /discovery/events | eventName、journeyId，可传 knowledgeBaseId、resultCount，见[事件定义](../src/app/(frontend)/api/discovery/events/route.ts) |
| GET /creators/:username | 公开作者资料和在售知识库 |
| GET /knowledge-bases/:id | 基本资料、目录摘要、价格和当前阅读权提示 |
| GET /knowledge-bases/:id/offer | 本次可选商品版本、价格、渠道和续购时间 |
| GET /notes/:id | 按 deliveryKind 区分 full、locked_preview 和 temporarily_restricted。只有 full 含 content |
| POST /notes/:id/open | 登录后实际打开全文再调用。作者不记进度，试读不覆盖会员进度 |

## 账户、订单和售后

| 方法和路径 | 参数与结果 |
| --- | --- |
| POST /auth/login、/auth/logout | 登录提交 email 或 phone、password、consent=true。退出无需参数 |
| POST /auth/email/:purpose | register、recover 或 bind。两步均传 email、consent=true，注册还需当前 legalVersion。先传 step=request，再传 step=verify、challenge、六位字符串 code。注册和找回另传 password。可传 returnTo，成功后读取 redirectTo |
| GET /account/me、/account/profile | 本人的公开资料和角色 |
| PATCH、DELETE /account/profile | 修改 username、displayName、bio。注销传 password 和 confirm=true |
| GET、POST、DELETE /account/avatar | 读取、上传或删除本人头像。文件字段 file，JPG、PNG 或 WebP，最大 5 MiB |
| GET /account/library | 本人订阅、有效期、最近阅读与续购选项 |
| GET /orders、/orders/:reference | 列表可传 page 和 status，状态为 pending、paid、cancelled 或 refunded。单笔收据核对本人或访客凭证 |
| POST /orders/lookup | 访客传 phone 和 consent=true，仅返回当前浏览器有凭证的订单 |
| POST /orders/checkout | 先查 offer，传 knowledgeBaseId、versionId、termDays（30 或 365）、acceptedTerms=true。可传 provider。重试沿用相同 idempotency-key 请求头及参数 |
| POST /orders/pay、/orders/cancel | 传 orderNumber。付款按返回的 paymentUrl 继续 |
| GET /orders/status | 传 orderNumber 查询渠道状态。访问收据页不会直接授予阅读权 |
| POST /orders/:reference/sandbox-confirm | 仅本地沙盒可模拟确认订单 |
| POST /orders/:reference/refund | 传 reason，申请全额退款。处理结果见订单列表 |
| GET、POST /support | 查询可传 page 和 order 或 note。提交指定 order 订单号或 note 数字 ID，另传 description 和 [reason 枚举](../src/packages/operations/support.ts) |

## 创作者

前缀 `/creator`。已登录可查邀请，只有读者可申请，其余操作限创作者本人。

| 方法和路径 | 参数与结果 |
| --- | --- |
| GET /invitation、POST /applications | 取 terms.id 和 legalVersion，申请传 invitation、legalVersion、agree=true、displayName、username、bio |
| GET /dashboard、/earnings | 工作台可按 knowledgeBaseId 过滤。收益下一页传 before=上次的 next |
| GET /knowledge-bases/:id | 自己的草稿、版本、销售状态和笔记清单 |
| POST /knowledge-bases、PUT /knowledge-bases/:id | 传 title、description、category、price30、price365。更新另传 updatedAt 与布尔值 submit，后者决定是否送审 |
| PATCH /knowledge-bases/:id/sale | 传生效版本 version 和 status，取 active 或 stopped |
| GET /notes/:id | 取自己的笔记草稿及 updatedAt |
| POST /knowledge-bases/:id/notes、PUT /notes/:id | 传 title、summary、body、position、audience（public 或 members）、布尔值 publish。更新另传 baseId 和 updatedAt |
| POST /notes/:id/withdraw | 传 updatedAt、confirm=true |

更新时原样回传最近读取的 updatedAt。遇到冲突先取最新内容，比较后再提交。审核通过后仍要单独开售。

## 管理员

前缀 `/admin`，限管理员。订单审核和差异复核前先读当前记录。

| 方法和路径 | 参数与结果 |
| --- | --- |
| GET /users、/kbs、/orders | page、pageSize、search 和[资源筛选项](../src/packages/operations/http.ts) |
| GET /notes、/audit | page、q。笔记可传 restricted=1 |
| POST /governance | id、reason 和[固定 command](../src/packages/operations/governance.ts)，用于申请审核、停启账户、停售和阅读限制 |
| GET /reviews、POST /reviews/:id | 列表按 page、q、status 取商品版本。审核传 decision=approved 或 rejected，退回必填 reason |
| GET、POST、PATCH、DELETE /categories | 分类字段、标识和操作原因见[管理字段定义](../src/packages/operations/lib/moderation.ts) |
| GET、PATCH /reports | 处理举报传 id、status，可传 reviewNote、takedown |
| GET /support、POST /support/:id/reply | 列表可传 page、view、q。回复传 kind、expected、command、reason，见[工单状态](../src/packages/operations/support.ts) |
| GET /orders/queue、/orders/:reference | 核对队列、交易事件、授权和退款请求编号 |
| POST /orders/:reference/refund、/orders/:reference/reconcile | 审核传 requestId、decision（approve 或 reject）、reason。单笔核对无需参数 |
| POST /sandbox/refund | 仅模拟订单可直接退款，传 orderNumber 和 reason |
| GET /finance/:id | 查询指定账户约定和收益，可传 before |
| POST /finance/:id/terms、/finance/:id/settlements | 约定传 expected（原约定编号，首次为 0）、rate（百分数字符串）、reason。登记线下结算传 through、amount、receipt、confirmed=true。仅生产可登记 |
| GET、POST /reconciliation | 查询可传 run、page、pending=1。启动传 day，格式 YYYY-MM-DD |
| POST /reconciliation/:run/review | 传 item 和 note，记录差异复核结果 |

### 知识库管理

集合地址为 `/api/v2/admin/kbs`，不带末尾斜杠。下表中的 `/:base` 路径追加在集合地址后，`:base` 是知识库编号，`:item` 是栏目或笔记编号。写入成功返回 `data.id`，创建返回 201，其他成功写入返回 200。所有 PUT、PATCH、DELETE 和恢复操作都须传对应记录最新的 `updatedAt`。DELETE 另传 `confirm: true` 与 1 至 500 字的 `reason`。遇到 409 先检查更新时间、审核状态、阅读限制、栏目归属和同名记录，保留本地修改后再刷新。

| 方法和路径 | 请求和结果 |
| --- | --- |
| GET /api/v2/admin/kbs | 可传 archived=0 排除回收站，传 1 只查回收站，省略时返回全部。回收站条目状态为 ARCHIVED，可见性为 PRIVATE，单列在 stats.archived |
| POST /api/v2/admin/kbs | 传 creatorId、title、description、category、price30、price365、cover。价格用分，0 表示不提供该期限。cover 为站内 /covers/ 文件路径或 null。新库为停售草稿 |
| GET /:base | 当前设置、创作者、draft 草稿、version 生效版本、pending 待审版本、archivedAt 和 updatedAt |
| PUT /:base | 传建库字段（去掉 creatorId）和布尔值 submit。false 保存草稿，true 同时送审。封面立即生效。待审时请先完成审核 |
| PATCH /:base/sale | 传 version 和 status（active 或 stopped）。只可开售已审核且不受限的生效版本 |
| DELETE /:base、POST /:base/restore | 移至回收站、恢复。均为停售，不撤销已有订阅 |
| GET /:base/sections、GET /:base/sections/:item | 栏目列表和单项，含笔记数 count |
| POST /:base/sections、PUT /:base/sections/:item | title 同库唯一，最多 80 字。position 为非负整数 |
| DELETE /:base/sections/:item | 只可删除没有草稿或已发布笔记的栏目 |
| GET /:base/notes、GET /:base/notes/:item | 获取未撤回笔记列表或包含正文和草稿的单篇详情 |
| POST /:base/notes、PUT /:base/notes/:item | title、summary、body、position、sectionId、audience（public 或 members）、布尔值 publish。未分栏用 null。同库移动时改 sectionId。已发布笔记须保持阅读范围并传 publish=true |
| DELETE /:base/notes/:item | 撤回笔记。撤回前已获阅读权的订阅者在原有效期内仍可访问已发布的正文 |

公开知识库详情的 `notes[].section` 为 `{ id, title, position }` 或 null。空栏目不公开。栏目和笔记按各自的 position、id 升序排列，未分栏排在最后。

## 子站与脚本

`GET /public/subsites/:slug` 读取已发布快照。`POST /public/subsites/:slug/views` 传 path 和可选 pageId。登录后从 `GET /subsites` 进入管理列表。创建、成员、配置、页面、导航、展示位、分析、版本、订单归属及发布命令见[字段定义](../src/packages/subsites/lib/schemas.ts)与[发布契约测试](../tests/int/subsite-domain.int.spec.ts)。修改命令按约定传 revision，可传 idempotencyKey。重试须沿用原用户、版本号、键与参数。发生 409 先核对最新版本。恢复快照后须重新发布才对外可见。

服务端脚本用 `x-api-key` 调用 `GET /write?noteId=…` 或 `POST /write`。字段见[写入定义](../src/packages/ingest/lib/input.ts)。会员笔记传 `audience: "members"`，并提供可公开的 `summary`，否则会截取正文开头作为摘要。密钥只在受信任的服务端使用。脚本评论查询包含隐藏记录。

## 验证

[契约测试](../tests/int/hono.int.spec.ts)按注册表核对 Next 方法、接口目录、后台与创作者权限。隔离环境的 [HTTP 验收](../scripts/verify-preview.mjs)另测真实登录会话、访问范围、沙盒订单、退款与撤权。
