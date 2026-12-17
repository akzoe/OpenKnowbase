# 业务规则和代码位置

从用户动作找入口。改字段、状态或失败结果时，同时检查写入方、读取方和本节列出的测试。运行方法见[验收手册](verification.md)。

## 共用界面

前台、创作者工作台、验证邮件和法务页面使用英文。[主站框架](../src/app/(frontend)/SiteShell.tsx)按路径选择语言，管理员访问前台时也使用英文。运营后台保留中文，Payload 后台单独渲染。工单、退款和分成在两端按同一状态显示不同语言。金额仍用人民币，日期按北京时间显示。[本地示例](../scripts/seed-content.ts)使用英文。初始化不会覆盖已发布的笔记或现有资料。用户提交的内容和人工回复保留原文。

主站、[Payload 后台](../src/app/(payload)/custom.scss)和停用页共用[主题](../public/theme.css)，依据 [Mintlify Landing 1.1.0](https://www.mintlify.com/design.md)。首页和工作区遵循系统配色，Payload 也支持个人设置。Inter 从本站加载。标题优先用本机宋体，标签用本机等宽字体。插图和书本标志属于 OpenKnowbase。主站的导航、按钮、表单和弹窗使用[共用样式](../src/app/(frontend)/styles.css)。页面局部样式放在 CSS Modules，用 [cn](../src/lib/cn.ts)组合类名。桌面首页的标题与插图分栏，手机上先显示标题。账户菜单使用浏览器原生弹出层，旧浏览器使用折叠面板。

[主题契约测试](../tests/int/theme.int.spec.ts)核对主站和 Payload 的主题导入。停用页和订单颜色探针只依赖共享主题中无条件定义的变量。主站可用全局导航高度。组件内的变量只在本文件计入。选择器能否匹配、明暗模式下的实际颜色和长标题是否挤出按钮，仍由浏览器检查。

注销、移除头像、订单取消、退款、发布和运营审核等操作共用[确认弹窗](../src/app/(frontend)/ConfirmSubmit.tsx)。先检查表单，打开后默认聚焦取消。确认时保留原提交按钮的名称和值。运营列表的[操作表单](../src/app/(frontend)/admin/workspace-submit.tsx)在原处提示失败并保留输入。服务端仍独立核对身份、权限和记录状态。

## 发现与阅读

[首页](../src/app/(frontend)/page.tsx)和 [GET /api/discovery](../src/app/(frontend)/api/discovery/route.ts) 调用 [discover](../src/packages/discovery/search.ts)。[listBases](../src/packages/reading/catalog.ts) 取出有生效版本、在售、未受限且作者有效的知识库。没有匹配项时返回空列表。查询失败时，首页提供重新加载按钮，接口返回 500。

- `q` 只搜索名称和简介。`category` 可用分类名或分类链接中的 `slug`。停用分类后，该分类筛选返回空列表，符合上架条件的知识库仍可在「全部」中出现。无法匹配分类时，首页提示清除筛选，即使同时填了关键词。只有单独搜索关键词无结果时才建议缩短关键词。
- 首页正文按当前账户角色显示创作入口。创作者通过首屏、创作介绍或未筛选的空目录直接「Open dashboard」，即使当前没有自己的作品。其他身份保留原申请入口。
- 首页首屏说明公开笔记免登录、订阅到期不自动续费和登录后跨设备续读会员笔记。续读定位到笔记。订阅期限以各库实际选项为准。用[布局测试](../tests/e2e/layout.e2e.spec.ts)复查手机和桌面首屏。
- 主导航的搜索入口跳到首页搜索框并聚焦。首页内跳转会保留当前筛选。提交搜索后，页面滚动到目录结果。用[浏览器目录流程](../tests/e2e/frontend.e2e.spec.ts)复查锚点、焦点、筛选和窄屏布局。
- 默认按阅读人数排序，数据来自 `reading_history`。[首页展示和点击事件](../src/app/(frontend)/api/discovery/events/route.ts)写入 `discovery_events`，不参与排序。`sort=latest` 按更新时间排序。`page=2` 最多显示前 12 个，包含第 1 页的结果。每页增加 6 个名额，最多 50 页。还有匹配项未展示时用“已显示”，全部展示才用“共”。到上限时隐藏加载入口，计数仍按实际展示情况决定。
- 在售知识库的目录卡片会显示首篇已发布且未受限的公开笔记。未订阅读者打开试读页后，[订阅入口](../src/packages/reading/note.ts)指向同库首篇可购买的会员笔记。打开公开笔记不会覆盖可用的会员笔记续读记录。在新设备登录同一账户后，从[我的知识库](../src/app/(frontend)/account/library/page.tsx)继续阅读。
- [知识库详情](../src/app/(frontend)/kb-profile/[id]/page.tsx)的有效订阅面板在 `returnTo` 指定本库目录中的笔记时显示「继续阅读」。其他情况显示「开始阅读」，优先打开首篇会员笔记，其次打开目录首篇。空目录不显示阅读按钮。详情页不查询最近阅读记录。
- `cardsFor` 会按当前读者补充订阅和归属提示。目录接口返回 `private, no-store`。当前工作区的 `src/lib/catalog-cache.ts` 定义了 `invalidateCatalog`，还没有调用方。改缓存时要分开验证匿名读者、订阅读者和作者看到的卡片。

调整 `listBases` 时还要检查[创作者主页](../src/app/(frontend)/creator-profile/[username]/page.tsx)、[创作者公开接口](../src/app/(frontend)/api/creator-public/[username]/route.ts)和[站点地图](../src/app/sitemap.ts)。前两处会先取完整列表再按作者筛选。站点地图从这些知识库中只收录已发布、公开且未受限的笔记。用 [HTTP 检查](../scripts/verify-preview.mjs)核对目录、旧创作者链接和站点地图。

[笔记页](../src/app/(frontend)/kb-note/[id]/page.tsx)和[单篇接口](../src/app/(frontend)/api/knowledge-notes/[id]/route.ts)都调用 [readNote](../src/packages/reading/note.ts)。

1. `noteContext` 一次取笔记、知识库和作者信息。`noteMetadata` 仅对可索引的公开内容给出摘要。`noteAccess` 判断身份和阅读权。普通读者看不到草稿和没有生效版本的知识库笔记。作者可以看自己的草稿。
2. 受限内容返回 `temporarily_restricted`。会员笔记没有有效授权时返回 `locked_preview`，可显示摘要，查询不取正文。已撤回的笔记只对作者或满足撤回时间条件的授权读者保留。停售会阻止新购买，已有授权仍需逐次核实。
3. `deliveryFor` 核对原修改时间，再按栏目顺序和编号、栏内顺序和笔记编号找同库可见的相邻笔记，未分栏排在最后。完整阅读才取正文。两次查询之间笔记的 `updated_at` 变化时，放弃本次结果。接口找不到内容返回 404，查询异常返回 500。`recordOpening` 在[实际打开后](../src/app/(frontend)/kb-note/[id]/actions.ts)为已登录、能读全文的非作者更新最近阅读。单独请求接口不会写进度。

验收用[目录测试](../tests/int/discovery.int.spec.ts)和[阅读测试](../tests/int/access.int.spec.ts)。匿名读公开笔记的测试只允许两次数据库查询。这个数字不包含登录、额外授权查询或浏览器耗时。

## 账户与文件

[新读者注册](../src/app/(frontend)/login/register.ts)使用 `/login?mode=register`，阅读协议后经[邮箱验证](email.md)创建读者并登录。读者和创作者可验证原邮箱重设密码并清除旧会话。旧手机号账户登录后可以绑定邮箱，保留原编号和订单。支持 [Google 和 Apple](social.md) 注册和登录。同邮箱需登录原账户再绑定。登录、注册和找回都通过 `safeReturnTo` 返回原站结账页或笔记。

前台密码字段默认遮蔽，眼睛按钮可显示或隐藏输入。按钮保留英文读屏标签。[账户浏览器测试](../tests/e2e/account.e2e.spec.ts)覆盖登录页的点击和键盘切换。

`/login` 的[表单操作](../src/packages/identity/actions.ts)与 `/api/auth/login` 的[请求处理](../src/packages/identity/http.ts)共用 [signIn](../src/packages/identity/login.ts)。浏览器接口用 [sameOrigin](../src/packages/http/origin.ts) 核对来源。[viewer](../src/packages/identity/session.ts) 读取当前有效账户。`requireRole` 限制角色，具体业务还要检查资源归属。[本地模拟流程](../src/packages/verification/sandbox.ts)保留指定演示号码。回环地址可模拟邮箱注册和找回。验证码有效期五分钟，数据库保存校验摘要。

[头像接口](../src/app/(frontend)/api/v1/account/avatar/route.ts)只操作本人 R2 对象 `avatars/{用户编号}`。接受 JPG、PNG、WebP，最大 5 MiB。文件校验在[独立上传模块](../src/packages/avatars/raster.ts)。Payload 的 [Media 集合](../src/collections/Media.ts)走另一个存储路径，由官方 R2 插件管理。

`deleteReader` 重新核对读者身份，先删头像，再匿名化账户并清理会话，保留订单历史。两步无法一起回滚。遇到 503 时分别核实头像和账户状态，再决定是否重试。

验收用[身份](../tests/int/identity.int.spec.ts)、[账户](../tests/int/account.int.spec.ts)、[头像](../tests/int/avatar.int.spec.ts)、[图片格式](../tests/int/raster-upload.int.spec.ts)和[媒体存储](../tests/int/media.int.spec.ts)测试。升级 Payload 还要核对[登录修复](verification.md#登录修复)。

## 创作与运营

管理员通过[创作者结算](../src/app/(frontend)/admin/finance/page.tsx)给读者账户登记邀请和分成比例。读者进入 `/creator-onboarding` 确认后提交，后台审核通过才有创作权限。审核中不改约。详见[邀请和结算](earnings.md)。

创作者从 `/kb-create` 建库，在 `/creator-products/[knowledgeBaseId]` 编辑商品，在 `/kb-note-edit/[id]` 编辑笔记。[创作表单](../src/app/(frontend)/(creator)/actions.ts)调用[创作服务](../src/packages/publishing/author.ts)。

- `saveProduct` 保存草稿或提交一个 `pending` 版本。有待审版本时不能再次修改商品。旧表单冲突时刷新后比较内容。`saveNote` 单独控制笔记草稿和发布。
- `/admin/content-review` 调用 `reviewVersion`。仅处理待审版本，退回需填写原因。重新提交时，商品内容或价格必须与上一版和当前生效版都不同。通过后更新 `effective_version_id` 并停售。创作者调用 `setSale` 才能上架。
- [运营操作](../src/app/(frontend)/admin/actions.ts)管理角色申请、禁用、强制停售和阅读限制。解除强制停售不会自动开售。更新和对应审计一起写入 D1。改后台时同时检查[管理接口](../src/packages/operations/http.ts)和[分类等管理逻辑](../src/packages/operations/moderation.ts)。

验收用[创作测试](../tests/int/creator.int.spec.ts)、[运营测试](../tests/int/admin.int.spec.ts)、[管理接口测试](../tests/int/admin-api.int.spec.ts)、[浏览器审核与上架流程](../tests/e2e/admin.e2e.spec.ts)和[平台限制与退款流程](../tests/e2e/governance.e2e.spec.ts)。重点复查审核通过到主动上架之间的状态。

### 管理员编辑知识库

从 [知识库管理](../src/app/(frontend)/admin/kbs/page.tsx)进入[单库编辑页](../src/app/(frontend)/admin/kbs/[id]/page.tsx)。设置、栏目和内容表单共用 [Hono 管理接口](api.md#知识库管理)。[写入服务](../src/packages/publishing/lib/admin.ts)在同一 D1 批次中检查管理员、资源所属库、更新时间并记录审计。建库时选择启用的创作者，已有库不转移订单归属。商品草稿送审后走原审核流程，封面可以单独更新。

[栏目迁移](../src/migrations/20261218_060000_kb_sections.ts)增加 `kb_sections`、`notes.section_id` 和 `knowledge_bases.archived_at`。全站分类和库内栏目独立。原笔记默认未分栏。非空栏目要先移动笔记，空栏目删除后无法恢复。删除笔记沿用撤回规则。删除知识库将其移入回收站并停售，保留历史订单、内容和有效订阅。恢复后仍须手动开售。限制阅读、待审核和回收站各自保留状态检查。

## 订单与授权

订单流程的主操作沿用 `.btn` 墨黑底色，青柠色标出当前步骤。次要操作沿用 `.btn.secondary`。售后单独设置提交按钮。

`/checkout/[knowledgeBaseId]`、`/payment/qr` 和 `/admin/orders` 共用[交易逻辑](../src/packages/payments/orders.ts)。`sandboxEnabled` 要求本地和模拟开关同时开启，Worker 中关闭模拟支付。真实支付使用 [Airwallex 托管收银台](../src/packages/airwallex/index.ts)。原 Stripe 订单和对账批次保留历史标签。[收款与退款操作手册](payments.md)列出部署配置、渠道通知、对账与异常处理。

- `createOrder` 从当前审核通过的版本读取价格，以人民币分保存。相同订单号、买家、知识库、版本和期限可重查原单。独立的[结账接口](../src/app/(frontend)/api/knowledge-base-products/checkout/route.ts)要求同源、已登录的 JSON 请求。重试时沿用原 `idempotency-key` 请求头和参数。未设置该头时，每次请求会生成新订单号。
- `confirmSandboxOrder` 复核购买时的条款和价格，在 D1 同批记录审计、发放授权并将订单从 `pending` 改为 `paid`。续购接在已有有效期后。取消和付款只允许一个成功。结果不明时先查原单。
- [真实支付](../src/packages/payments/process.ts)只接受已登录买家。结账前检查商品、价格和购买确认记录。支付返回页、[签名通知](../src/app/api/payments/airwallex/webhook/route.ts)和管理员对账都向渠道查原单。核对订单、金额、币种和支付流水后，按已接受的订单快照发放授权。已建单后停售不取消已收款订单。内容限制和账户状态仍由阅读端检查。续购与模拟支付共用同一套授权写入。
- [继续支付](../src/app/(frontend)/api/knowledge-base-products/orders/payment-intent/route.ts)使用同源 POST，JSON 只传 `orderNumber`。用 `GET /api/payments/status?orderNumber=…` 查询本人订单。查询只同步原单。服务端不会因返回链接或浏览器声称成功而授权。
- 读者从[我的订单](../src/app/(frontend)/account/orders/page.tsx)申请全额退款。管理员在[订单管理](../src/app/(frontend)/admin/orders/page.tsx)核对申请编号并审核。拒绝后可重新申请。批准后进入处理中，等待渠道确认。[交易迁移](../src/migrations/20261216_160000_transactions.ts)用触发器在同一事务中写入退款结果、审计和撤权。[交易明细](../src/packages/payments/history.ts)合并审计与渠道事件。未完成的退款、明确异常、补偿停滞或缺少跟踪信息的超时待付单进入[核对队列](operations.md#就绪与业务告警)。
- 仅未申请过退款的本地模拟订单允许管理员直接调用 `refundOrder`，要求填写原因。退款只撤销本单授权，写入审计并改为 `refunded`。重复退款失败。读者的 [activeGrant](../src/packages/reading/catalog.ts) 同时核对付款、账户和授权，起点包含，终点不包含。
- [访客订单凭证](../src/packages/guest-orders/proof.ts)只关联单笔订单。手机号用于筛选当前浏览器已经持有的订单。访客凭证不会变成账户登录状态。

- [定期核对](payments.md#定期核对)处理超时支付和已批准的退款。结果不明时先查渠道，失败记录在问题解决前保留。[渠道对账](reconciliation.md)按北京时间核对已结束的结算日，不修改交易。
- [收益迁移](../src/migrations/20261217_050000_revenue.ts)保存订单分成。真实支付必须有原约定。付款记收入，退款冲销，结算后退款的差额从后续收益抵扣。管理员登记已完成的线下付款。详见[收益服务](../src/packages/earnings/statement.ts)和[分成测试](../tests/int/earnings.int.spec.ts)。
- 读者可从订单发起售后或申诉，从可见笔记举报。运营在 `/admin/support` 回复。工单处理不自动退款、撤权或下架。见[售后与举报](support.md)。

验收用[交易测试](../tests/int/commerce.int.spec.ts)、[新读者换机和审核退款流程](../tests/e2e/buyer-journey.e2e.spec.ts)和[浏览器购买流程](../tests/e2e/commerce.e2e.spec.ts)。检查重复下单、续购、退款后重新阅读和其他订单能否继续用。

## 写入接口

服务端脚本访问 [GET 和 POST /api/v1/write](../src/app/api/v1/write/route.ts)。两者使用 `x-api-key`。服务端 `OKB_API_KEY` 去掉两端空格后少于 24 个字符返回 503，调用方密钥不匹配返回 401。密钥只放服务端。请求字段以 `input` 的严格校验为准。

`POST` 成功返回 201、`type` 和新记录 `id`。JSON 或字段无效、指定的评论作者不存在或已禁用时返回 400。写笔记时找不到知识库、写评论时找不到笔记，返回 404。写入失败返回 500 时先核实是否已保存。重复提交笔记或评论可能生成多条记录。

- 旧脚本账户接口 `user` 提交 `phone`、`password` 和可选 `displayName`。固定创建读者，已有手机号返回 409。
- `note` 提交 `knowledgeBaseId`、`title`、`body`。`audience` 默认 `public`。会员笔记要传 `members`，并明确填写可公开的 `summary`。省略摘要时会从正文开头截取最多 160 个字符。`createNote` 直接保存为 `published`。响应 `visibility` 依次考虑无生效版本、受限、公开或会员。知识库状态改变时，实际阅读仍由 [readNote](../src/packages/reading/note.ts) 判断。
- `comment` 提交 `noteId`、`body` 和可选 `authorId`、`authorName`。`GET ?noteId=1` 按编号升序返回最多 200 条。[评论表](../src/migrations/20261214_120000_comments.ts)有隐藏状态，当前查询没有按状态过滤。不要把此结果直接用作公开评论列表。

验收用[写入测试](../tests/int/write-api.int.spec.ts)和[会员笔记反例](verification.md#会员笔记反例)。原来的 `/api/v1/integration/*` 专用处理器已从当前工作区移除。

## 子站发布

`/api/v1/subsites` 管理成员、页面、导航和展示位。`/api/v1/public/subsites/[slug]` 读取已发布版本。[请求分派](../src/packages/subsites/http.ts)对写入检查同源，对管理接口检查登录，[请求字段](../src/packages/subsites/lib/schemas.ts)定义各命令。[服务](../src/packages/subsites/lib/service.ts)检查成员角色，站主或平台管理员可发布。

当前仓库通过 JSON 接口交付子站内容。[公开路由](../src/app/api/v1/public/subsites/[...segments]/route.ts)由客户端调用，页面渲染由调用方负责。

`POST /api/v1/subsites/{id}/publish` 带 `revision`，可附 `idempotencyKey`。[applyCommand](../src/packages/subsites/lib/domain.ts) 校验草稿和引用资源，[executeCommand](../src/packages/subsites/lib/d1-repository.ts) 保存当前状态、发布快照和审计。当前状态编码上限为 1,900,000 字节。恢复旧版只改草稿，重新发布后才影响公开内容。

重试前会重新检查操作权限。同一用户在同一子站仍有权限时，重复相同操作并沿用原键、原请求版本号和参数，可取回原结果。换参数或版本号后复用旧键会冲突。发生 409 时核对原请求和最新版本，避免用旧表单覆盖新内容。子站订单查询依赖已有归属记录，主站结账不会自动写入归属。用[子站逻辑](../tests/int/subsite-domain.int.spec.ts)、[接口](../tests/int/subsite-api.int.spec.ts)和[浏览器流程](../tests/e2e/subsite.e2e.spec.ts)核对。

## 路由与存储

[全站 HTTP API](api.md) 从 [Hono 路由](../src/packages/http/index.ts)进入，和页面共用会话、阅读授权、订单与运营服务。新接口放在 `/api/v2`。复查[契约测试](../tests/int/hono.int.spec.ts)和[隔离环境的 HTTP 检查](../scripts/verify-preview.mjs)。

[就绪检查](../src/packages/health/server.ts)检查核心表及补偿字段。它不验证商户、邮件、第三方授权或 R2。发布脚本先核对候选提交、Ubuntu 预览结果、回退版本、审批和备份证据。部署、告警和恢复见[运维操作](operations.md)。

- [Next.js 配置](../next.config.ts)保留部分 `.html` 旧链接、登录跳转和停用页面。`/search` 跳转到首页，旧 `GET /api/search` 和 `GET /api/comments` 经[停用处理器](../src/packages/http/retired.ts)返回 410。改路由时对照 [HTTP 检查](../scripts/verify-preview.mjs)。配置还把 `experimental.cpus` 设为 1。生产构建收集页面数据时，多个 worker 会同时打开本地 D1 文件并触发 `SQLITE_BUSY`，见[经验台账 L6](verification.md#经验台账)。
- [法律与帮助](legal.md)的页脚、目录和站点地图共用[页面清单](../src/packages/legal/documents.ts)。`/terms`、`/privacy`、`/cookies`、`/copyright`、`/contact`、`/about` 永久跳转到对应的 `/legal/` 页面。仅恢复 `/about` 本身，旧子路径仍停用。
- `/learn` 和其子路径由[独立停用页](../src/app/(frontend)/learn/[[...path]]/route.ts)返回 HTTP 410 的 HTML，提供目录和账户入口，页头品牌链接返回首页。
- [Payload 配置](../src/payload.config.ts)注册集合并关闭 GraphQL。Node 预览进程内复用一个 Wrangler 本地 D1 和 R2 代理，避免不同路由包争用同一数据库。远端迁移和线上 Worker 不复用本地代理。通用集合[权限](../src/collections/access.ts)仅允许有效管理员读取，禁止直接增删改。业务服务另行核对调用人。用[集合权限测试](../tests/int/api.int.spec.ts)复查。
- [数据模型](../src/collections/Domain.ts)与[迁移清单](../src/migrations/index.ts)共同决定 D1 结构。`push` 已关闭。子站、分类和评论等表也要检查迁移。改结构先查所有直接查询和写入，新增迁移并登记顺序。已执行过的迁移内容有变化时，先对照现有库和迁移记录，不能假定重跑会更新表。
- 改绑定或集合后在隔离副本运行 `pnpm generate:types`，变更后台组件时运行 `pnpm generate:importmap`。核对生成差异和实际调用方，再按[扩大检查范围](verification.md#扩大检查范围)验证。
