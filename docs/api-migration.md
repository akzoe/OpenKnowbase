# OpenKnowbase API 迁移对照

2026 年 12 月 14 日按源站 `app/api` 下的 89 个路由文件静态核对。每个路径只计一次，同一路径的不同方法分别说明。**目前仅支持沙盒交易，未接入真实收款、支付回调和渠道退款。** 本文不代表运行验证或完整兼容性结论。

| 源站路径的去向 | 路径数 |
| --- | ---: |
| 保留全部或部分 HTTP 方法，含创作者别名 | 23 |
| 子站管理及公开接口，合并为两个动态路由 | 31 |
| 仅有页面服务端操作，或尚无对应功能 | 12 |
| 继续返回 HTTP 410 | 21 |
| 原停用路径改由 Payload 私有集合处理 | 2 |
| **合计** | **89** |

下表路径统一省略 `/api` 前缀。`[id]` 等表示路径参数。服务端操作供站内表单调用，旧客户端不能按原 HTTP 地址直接调用。v1 的 JSON 响应采用 `data`、`error`、`meta` 结构。接入方须重新核对字段、编号和权限，写请求须满足同源检查。

## 业务与运行状态 · 23 条

| 源站方法与路径 | 当前调用方式及差异 |
| --- | --- |
| `GET /health/live`、`GET /health/ready`、`GET /v1/health` | 保留。前者报告进程存活，后两者检查 D1 核心业务表，不可用时返回 503。 |
| `GET /discovery` | 按 `q`、`category`、`sort`、`page` 查询在售知识库，返回截至该页的累计结果。分类支持名称或 `slug` 筛选，目录隐藏停用或未使用的分类。 |
| `POST /discovery/events` | JSON 最多 4096 字节，必填 `eventName` 和 UUID 格式的 `journeyId`。支持曝光、点击、搜索提交和无结果事件。可传 `knowledgeBaseId`、`resultCount`，不保存订单号或搜索词。每个 `journeyId` 每分钟最多记录 120 次，写入或超限均返回 204。 |
| `GET /users/[username]` | 合法用户名重写到 `GET /creator-public/[username]`，仅提供创作者公开资料和在售知识库。纯数字及保留名称仍由 Payload 处理。 |
| `GET /knowledge-notes/[id]` | 与阅读页共用 `readNote`。按访问权返回正文、锁定预览或受限状态。无法访问的草稿等返回 404。 |
| `POST /auth/login`、`POST /auth/logout` | 与页面的 `login`、`logout` 共用身份服务。登录要求明确同意协议。 |
| `GET /v1/account/me`、`GET PATCH DELETE /v1/account/profile` | 两个 GET 返回相同的本人资料。PATCH 支持用户名、显示名和简介。DELETE 仅限读者自助注销，保留交易记录。页面操作为 `saveProfile`、`closeAccount`。 |
| `POST /v1/account/avatar` | 仅限本人。以 `multipart/form-data` 提交唯一字段 `file`，支持 JPEG、PNG、WebP，最大 5 MiB。图片存入 R2，返回的 `avatarUrl` 仅本人可访问。新增同路径 GET 读取图片和 DELETE 移除头像。 |
| `GET /v1/creator/dashboard` | 仅限创作者。可按 `knowledgeBaseId` 查询本人的产品草稿，省略时返回知识库、产品、笔记草稿及上架准备进度。 |
| `POST /knowledge-base-products/checkout` | 仅限已登录用户在沙盒下单。用发现列表的 `id` 和 `versionId` 提交 `knowledgeBaseId`、`versionId`，另传 `termDays`（30 或 365）及 `acceptedTerms=true`。可传 `Idempotency-Key`。游客通过站内结账表单下单。 |
| `GET /knowledge-base-products/orders/status` | 用 `order_number` 查本人或本浏览器有权查看的订单。返回 `pending`、`completed` 或 `failed`，不主动向渠道查单。 |
| `GET /orders`、`POST /orders/cancel` | GET 分页列出本人订单，金额为人民币元。POST 用 `orderNumber` 取消有权操作的待付沙盒订单，页面也调用 `cancelOrder`。 |
| `GET PATCH DELETE /admin/users`、`GET PATCH /admin/kbs` | HTTP 仅保留管理员 GET。停用或恢复账户、审核创作者申请、限制销售及内容改用 `governanceAction`。原用户删除接口未迁移。产品版本审核走 `reviewAction`。 |
| `GET /admin/orders`、`POST /admin/product-orders/refund` | 管理员查询订单及统计。`export=1` 仅返回筛选结果的前 500 条。退款提交 `orderNumber`、`reason`，与 `refundAction` 共用 `refundOrder`，撤销对应阅读授权。 |
| `GET POST PATCH DELETE /admin/categories` | 管理员查询及维护分类。创建时提交 `name`、`slug`，修改和删除用 UUID。除仅调整 `sortOrder` 外，写操作需提供 `reason`。知识库仍在引用的分类无法改名或删除，返回 409。公开目录仍走 `/discovery`。 |
| `GET PATCH /admin/reports` | 管理员筛选和处理已有的用户、笔记举报。PATCH 提交举报 UUID `id` 和 `status`，结案后不能改判。仅笔记举报可在 `RESOLVED` 时附 `takedown=true` 和 `reviewNote` 撤回笔记，撤回前已生效且仍有效的阅读授权保留。未提供提交新举报的接口。 |

## 子站 · 31 条

通过 `GET POST /v1/subsites` 列出或创建子站，通过 `GET /v1/subsites/[subsiteId]` 查看详情。以下 27 条路径均接在 `/v1/subsites/[subsiteId]` 之后。管理操作按平台及子站角色授权，公开接口另列。

| 方法 | 管理路径后缀 |
| --- | --- |
| `PATCH` | `/config`、`/slug` |
| `POST` | `/ownership`、`/publish`、`/offline`、`/archive`、`/restore`、`/restore-version` |
| `GET POST` | `/members`、`/pages`、`/navigation`、`/placements` |
| `PATCH DELETE` | `/members/[memberUserId]` |
| `GET PATCH DELETE` | `/pages/[pageId]`、`/navigation/[itemId]`、`/placements/[placementId]` |
| `POST` | `/pages/home`、`/pages/reorder`、`/navigation/reorder`、`/placements/reorder` |
| `GET` | `/validation`、`/versions`、`/versions/[versionNo]`、`/audit`、`/analytics`、`/orders`、`/orders/[orderNumber]` |

公开入口 `GET /v1/public/subsites/[slug]` 读取已发布快照，`POST /v1/public/subsites/[slug]/views` 记录浏览。子站、页面、导航和展示位使用 UUID，平台用户与知识库使用正整数编号。产品展示位也使用知识库编号。写入字段、并发版本和幂等参数见[子站请求定义](../src/lib/subsite-api/schemas.ts)。

**子站订单归属沿用源站限制。** 源站和当前项目都实现了 `record_order_attribution`，但源站只在测试中显式调用该命令。两边的结账流程均未见自动写入归属的调用，因此子站订单列表可能遗漏从子站发起的购买。

`/analytics` 的订单口径有变。源站返回全部归属数，并从最近 100 条中统计非待付订单。当前项目按归属时间统计近 30 天的订单，仅将 `paid` 计入已付数。

## 旧 HTTP 调用无直接替代 · 12 条

| 源站方法与路径 | 迁移情况 |
| --- | --- |
| `POST /auth/recover-sms`、`POST /auth/recover-password` | 账户恢复页改用 `recover` 服务端操作，仅限预览环境的模拟流程。未接入生产短信。 |
| `GET /knowledge-base-products/orders/session` | 站内结账及模拟付款通过 `createOrder`、`confirmSandboxOrder` 处理。游客只能按订单获得阅读权，不能据此登录。`lookupOrders` 只查询本浏览器可访问的游客订单。 |
| `POST /knowledge-base-products/orders/claim/notify-subscribe` | 未接入微信认领通知。 |
| `GET /payments/wechat/oauth`、`GET /payments/wechat/jsapi-config`、`GET /payments/wechat-native/resume` | 未接入微信授权、JSAPI 配置或原生支付恢复。 |
| `POST /payments/wechat/notify`、`POST /payments/alipay/notify`、`POST /stripe/webhook` | 三个回调端点均未接入，请勿向这些地址投递真实交易通知。 |
| `GET /cron/payments`、`GET /cron/maintenance` | 未提供旧版待支付订单恢复、待注销账户对账任务。 |

## 源站已停用 · 23 条

以下 21 条路径按列出的方法继续返回 **410 Gone**。旧版和管理端返回 `error` 文本，v1 帖子接口返回带请求编号的 v1 错误结构。详见[停用响应](../src/lib/retired-api.ts)。

| 方法 | 路径 |
| --- | --- |
| `GET POST` | `/posts`、`/v1/posts`、`/comments`、`/messages` |
| `GET PATCH DELETE` | `/posts/[id]`、`/v1/posts/[id]` |
| `PATCH DELETE` | `/comments/[id]`、`/messages/[id]` |
| `POST` | `/likes`、`/follows` |
| `GET PATCH POST` | `/notifications` |
| `DELETE` | `/notifications/[id]`、`/admin/posts/[id]` |
| `PATCH` | `/admin/posts/[id]/pin` |
| `GET PATCH` | `/admin/withdrawals` |
| `GET` | `/admin/posts`、`/admin/earnings`、`/categories`、`/search`、`/payments/status`、`/knowledge-base-products/orders/payment-intent` |

另外两条原停用路径 `GET /knowledge-bases`、`GET PATCH DELETE /knowledge-bases/[id]` 由 Payload 私有集合接管。仅启用中的管理员可读，集合接口拒绝直接写入，不再承诺返回 410。公开目录请用 `GET /discovery`。
