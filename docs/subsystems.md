# 业务规则和代码位置

从用户动作找入口。改字段、状态或失败结果时，同时检查写入方、读取方和本节列出的测试。运行方法见[验收手册](verification.md)。

## 发现与阅读

[首页](../src/app/(frontend)/page.tsx)和 [GET /api/discovery](../src/app/(frontend)/api/discovery/route.ts) 调用 [discover](../src/app/(frontend)/_discovery/catalog.ts)。[listBases](../src/lib/catalog.ts) 取出有生效版本、在售、未受限且作者有效的知识库。没有匹配项时返回空列表。查询失败时，首页提供重新加载按钮，接口返回 500。

- `q` 只搜索名称和简介。`category` 可用分类名或分类链接中的 `slug`。停用分类后，该分类筛选返回空列表，符合上架条件的知识库仍可在「全部」中出现。
- 主导航的搜索入口跳到首页搜索框并聚焦。首页内跳转会保留当前筛选。提交搜索后，页面滚动到目录结果。用[浏览器目录流程](../tests/e2e/frontend.e2e.spec.ts)复查锚点、焦点、筛选和窄屏布局。
- 默认按阅读人数排序，数据来自 `reading_history`。[首页展示和点击事件](../src/app/(frontend)/api/discovery/events/route.ts)写入 `discovery_events`，不参与排序。`sort=latest` 按更新时间排序。`page=2` 最多显示前 12 个，包含第 1 页的结果。每页增加 6 个名额，最多 50 页。
- `cardsFor` 会按当前读者补充订阅和归属提示。目录接口返回 `private, no-store`。当前工作区的 `src/lib/catalog-cache.ts` 定义了 `invalidateCatalog`，还没有调用方。改缓存时要分开验证匿名读者、订阅读者和作者看到的卡片。

调整 `listBases` 时还要检查[创作者主页](../src/app/(frontend)/creator-profile/[username]/page.tsx)、[创作者公开接口](../src/app/(frontend)/api/creator-public/[username]/route.ts)和[站点地图](../src/app/sitemap.ts)。前两处会先取完整列表再按作者筛选。站点地图从这些知识库中只收录已发布、公开且未受限的笔记。用 [HTTP 检查](../scripts/verify-preview.mjs)核对目录、旧创作者链接和站点地图。

[笔记页](../src/app/(frontend)/kb-note/[id]/page.tsx)和[单篇接口](../src/app/(frontend)/api/knowledge-notes/[id]/route.ts)都调用 [readNote](../src/lib/reading.ts)。

1. `noteContext` 一次取笔记、知识库和作者信息。`noteMetadata` 仅对可索引的公开内容给出摘要。`noteAccess` 判断身份和阅读权。普通读者看不到草稿和没有生效版本的知识库笔记。作者可以看自己的草稿。
2. 受限内容返回 `temporarily_restricted`。会员笔记没有有效授权时返回 `locked_preview`，可显示摘要，查询不取正文。已撤回的笔记只对作者或满足撤回时间条件的授权读者保留。停售会阻止新购买，已有授权仍需逐次核实。
3. `deliveryFor` 核对原修改时间，再按 `(position, id)` 找同库可见的相邻笔记。完整阅读才取正文。两次查询之间笔记的 `updated_at` 变化时，放弃本次结果。接口找不到内容返回 404，查询异常返回 500。`recordOpening` 在[实际打开后](../src/app/(frontend)/kb-note/[id]/actions.ts)为已登录、能读全文的非作者更新最近阅读。单独请求接口不会写进度。

验收用[目录测试](../tests/int/discovery.int.spec.ts)和[阅读测试](../tests/int/access.int.spec.ts)。匿名读公开笔记的测试只允许两次数据库查询。这个数字不包含登录、额外授权查询或浏览器耗时。

## 账户与文件

`/login` 的[表单操作](../src/lib/auth-actions.ts)与 `/api/auth/login` 的[请求处理](../src/lib/identity-http.ts)共用 [signIn](../src/lib/identity-operations.ts)。浏览器接口用 [sameOrigin](../src/lib/site-origin.ts) 核对来源。[viewer](../src/lib/auth.ts) 读取当前有效账户。`requireRole` 限制角色，具体业务还要检查资源归属。找回密码的[本地模拟流程](../src/lib/sandbox-recovery.ts)只支持指定测试号码，验证码保存在当前进程，五分钟过期。

[头像接口](../src/app/(frontend)/api/v1/account/avatar/route.ts)只操作本人 R2 对象 `avatars/{用户编号}`。接受 JPG、PNG、WebP，最大 5 MiB。文件校验在[独立上传模块](../src/modules/raster-upload.ts)。Payload 的 [Media 集合](../src/collections/Media.ts)走另一个存储路径，由官方 R2 插件管理。

`deleteReader` 重新核对读者身份，先删头像，再匿名化账户并清理会话，保留订单历史。两步无法一起回滚。遇到 503 时分别核实头像和账户状态，再决定是否重试。

验收用[身份](../tests/int/identity.int.spec.ts)、[账户](../tests/int/account.int.spec.ts)、[头像](../tests/int/avatar.int.spec.ts)、[图片格式](../tests/int/raster-upload.int.spec.ts)和[媒体存储](../tests/int/media.int.spec.ts)测试。升级 Payload 还要核对[登录修复](verification.md#登录修复)。

## 创作与运营

创作者从 `/kb-create` 建库，在 `/creator-products/[knowledgeBaseId]` 编辑商品，在 `/kb-note-edit/[id]` 编辑笔记。[创作表单](../src/app/(frontend)/(creator)/actions.ts)调用[创作服务](../src/lib/creator.ts)。

- `saveProduct` 保存草稿或提交一个 `pending` 版本。有待审版本时不能再次修改商品。旧表单冲突时刷新后比较内容。`saveNote` 单独控制笔记草稿和发布。
- `/admin/content-review` 调用 `reviewVersion`。仅处理待审版本，退回需填写原因。重新提交时，商品内容或价格必须与上一版和当前生效版都不同。通过后更新 `effective_version_id` 并停售。创作者调用 `setSale` 才能上架。
- [运营操作](../src/app/(frontend)/admin/actions.ts)管理角色申请、禁用、强制停售和阅读限制。解除强制停售不会自动开售。更新和对应审计一起写入 D1。改后台时同时检查[管理接口](../src/lib/admin-api.ts)和[分类等管理逻辑](../src/lib/admin-moderation.ts)。

验收用[创作测试](../tests/int/creator.int.spec.ts)、[运营测试](../tests/int/admin.int.spec.ts)、[管理接口测试](../tests/int/admin-api.int.spec.ts)、[浏览器审核与上架流程](../tests/e2e/admin.e2e.spec.ts)和[平台限制与退款流程](../tests/e2e/governance.e2e.spec.ts)。重点复查审核通过到主动上架之间的状态。

## 订单与授权

`/checkout/[knowledgeBaseId]`、`/payment/qr` 和 `/admin/orders` 共用[交易逻辑](../src/lib/commerce.ts)。`sandboxEnabled` 要求本地和模拟开关同时开启，Worker 中关闭模拟支付。真实扣款和退款未在这条路径实现。

- `createOrder` 从当前审核通过的版本读取价格，以人民币分保存。相同订单号、买家、知识库、版本和期限可重查原单。独立的[结账接口](../src/app/(frontend)/api/knowledge-base-products/checkout/route.ts)要求同源、已登录的 JSON 请求。重试时沿用原 `idempotency-key` 请求头和参数。未设置该头时，每次请求会生成新订单号。
- `confirmSandboxOrder` 复核购买时的条款和价格，在 D1 同批记录审计、发放授权并将订单从 `pending` 改为 `paid`。续购接在已有有效期后。取消和付款只允许一个成功。结果不明时先查原单。
- `refundOrder` 要求管理员填写原因。退款只撤销本单授权，写入审计并改为 `refunded`。重复退款失败。读者的 [activeGrant](../src/lib/catalog.ts) 同时核对付款、账户和授权，起点包含，终点不包含。
- [访客订单凭证](../src/lib/order-proof.ts)只关联单笔订单。手机号用于筛选当前浏览器已经持有的订单。访客凭证不会变成账户登录状态。

验收用[交易测试](../tests/int/commerce.int.spec.ts)和[浏览器购买流程](../tests/e2e/commerce.e2e.spec.ts)。检查重复下单、续购、退款后重新阅读和其他订单能否继续用。

## 写入接口

服务端脚本访问 [GET 和 POST /api/v1/write](../src/app/api/v1/write/route.ts)。两者使用 `x-api-key`。服务端 `OKB_API_KEY` 去掉两端空格后少于 24 个字符返回 503，调用方密钥不匹配返回 401。密钥只放服务端。请求字段以 `input` 的严格校验为准。

`POST` 成功返回 201、`type` 和新记录 `id`。JSON 或字段无效、指定的评论作者不存在或已禁用时返回 400。写笔记时找不到知识库、写评论时找不到笔记，返回 404。写入失败返回 500 时先核实是否已保存。重复提交笔记或评论可能生成多条记录。

- `user` 提交 `phone`、`password` 和可选 `displayName`。固定创建读者，已有手机号返回 409。
- `note` 提交 `knowledgeBaseId`、`title`、`body`。`audience` 默认 `public`。会员笔记要传 `members`，并明确填写可公开的 `summary`。省略摘要时会从正文开头截取最多 160 个字符。`createNote` 直接保存为 `published`。响应 `visibility` 依次考虑无生效版本、受限、公开或会员。知识库状态改变时，实际阅读仍由 [readNote](../src/lib/reading.ts) 判断。
- `comment` 提交 `noteId`、`body` 和可选 `authorId`、`authorName`。`GET ?noteId=1` 按编号升序返回最多 200 条。[评论表](../src/migrations/20261214_120000_comments.ts)有隐藏状态，当前查询没有按状态过滤。不要把此结果直接用作公开评论列表。

验收用[写入测试](../tests/int/write-api.int.spec.ts)和[会员笔记反例](verification.md#会员笔记反例)。原来的 `/api/v1/integration/*` 专用处理器已从当前工作区移除。

## 子站发布

`/api/v1/subsites` 管理成员、页面、导航和展示位。`/api/v1/public/subsites/[slug]` 读取已发布版本。[请求分派](../src/lib/subsite-api/http.ts)对写入检查同源，对管理接口检查登录，[请求字段](../src/lib/subsite-api/schemas.ts)定义各命令。[服务](../src/lib/subsites/service.ts)检查成员角色，站主或平台管理员可发布。

当前仓库通过 JSON 接口交付子站内容。[公开路由](../src/app/api/v1/public/subsites/[...segments]/route.ts)由客户端调用，页面渲染由调用方负责。

`POST /api/v1/subsites/{id}/publish` 带 `revision`，可附 `idempotencyKey`。[applyCommand](../src/lib/subsites/domain.ts) 校验草稿和引用资源，[executeCommand](../src/lib/subsites/d1-repository.ts) 保存当前状态、发布快照和审计。当前状态编码上限为 1,900,000 字节。恢复旧版只改草稿，重新发布后才影响公开内容。

重试前会重新检查操作权限。同一用户在同一子站仍有权限时，重复相同操作并沿用原键、原请求版本号和参数，可取回原结果。换参数或版本号后复用旧键会冲突。发生 409 时核对原请求和最新版本，避免用旧表单覆盖新内容。子站订单查询依赖已有归属记录，主站结账不会自动写入归属。用[子站逻辑](../tests/int/subsite-domain.int.spec.ts)、[接口](../tests/int/subsite-api.int.spec.ts)和[浏览器流程](../tests/e2e/subsite.e2e.spec.ts)核对。

## 路由与存储

- [Next.js 配置](../next.config.ts)保留部分 `.html` 旧链接、登录跳转和停用页面。`/search` 跳转到首页，旧 `GET /api/search` 和 `GET /api/comments` 经[停用处理器](../src/lib/retired-api.ts)返回 410。改路由时对照 [HTTP 检查](../scripts/verify-preview.mjs)。配置还把 `experimental.cpus` 设为 1。生产构建收集页面数据时，多个 worker 会同时打开本地 D1 文件并触发 `SQLITE_BUSY`，见[经验台账 L6](verification.md#经验台账)。
- `/learn` 和其子路径由[独立停用页](../src/app/(frontend)/learn/[[...path]]/route.ts)返回 HTTP 410 的 HTML，继续提供首页、目录和账户入口。
- [Payload 配置](../src/payload.config.ts)注册集合并关闭 GraphQL。通用集合[权限](../src/collections/access.ts)仅允许有效管理员读取，禁止直接增删改。业务服务另行核对调用人。用[集合权限测试](../tests/int/api.int.spec.ts)复查。
- [数据模型](../src/collections/Domain.ts)与[迁移清单](../src/migrations/index.ts)共同决定 D1 结构。`push` 已关闭。子站、分类和评论等表也要检查迁移。改结构先查所有直接查询和写入，新增迁移并登记顺序。已执行过的迁移内容有变化时，先对照现有库和迁移记录，不能假定重跑会更新表。
- 改绑定或集合后在隔离副本运行 `pnpm generate:types`，变更后台组件时运行 `pnpm generate:importmap`。核对生成差异和实际调用方，再按[扩大检查范围](verification.md#扩大检查范围)验证。
