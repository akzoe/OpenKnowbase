# OpenKnowbase 深模块扫描

2026-12-18 · 基于 `9aa5e09` 的工作树，包括未提交的管理员知识库功能。下文保留迁移前的扫描证据，链接已更新。完整路径、依赖方向、调用方和测试替身见[逐文件索引](deep-modules-inventory.md)。

## 实施记录

扫描后在同一工作树实施。下表使用扫描编号，后续章节中的行号、依赖和数量均为迁移前证据。当前约束见[包约定](../src/packages/README.md)。

| 机会 | 已采用的边界 | 验证入口 |
|---|---|---|
| P01–P05 | [订单](../src/packages/payments/orders.ts)在下单时重查报价。[交易](../src/packages/payments/process.ts)按渠道处理关单和核对。授权只接收支付证据，退款、重试、事务共用检查在包内。 | commerce、pilot-acceptance |
| P06–P10 | [队列与流水](../src/packages/payments/history.ts)、[读者订单](../src/packages/payments/reader.ts)、[游客投影](../src/packages/guest-orders/lookup.ts)、[渠道账单](../src/packages/airwallex/statement.ts)、[回执](../src/packages/payments/status.ts)分开。运营队列包含待审核项，发布指标另查异常。 | pilot-acceptance、operations、payment-pages、identity、airwallex |
| K01–K05、K09 | [草稿](../src/packages/publishing/draft.ts)和金额精度公用。[版本](../src/packages/publishing/lib/transitions.ts)共用条件快照和批准条件。管理员可直接更新，作者可在已发布版本上保留草稿。新建发布和审计同批。单栏目按库和编号查询。 | admin-kbs、creator |
| K06–K08 | [管理命令](../src/packages/publishing/admin.ts)绑定目标、输入、版本和确认。[创作工作区](../src/packages/publishing/workspace.ts)先核对归属。归档、恢复和统计分别保留可见范围。 | admin-kbs、creator、admin-api |
| R01–R05 | [详情](../src/packages/reading/detail.ts)统一目录和身份。[排序](../src/packages/directory/order.ts)覆盖分栏、同序、无栏和双向翻页。[阅读](../src/packages/reading/note.ts)隐藏授权上下文，工单和进度只取各自字段。 | access、support、account |
| R06–R08 | [搜索](../src/packages/discovery/search.ts)、[事件契约](../src/packages/discovery/contract.ts)、作者卡片与[索引批次](../src/packages/discovery/indexable.ts)分开。 | discovery、api |
| I01–I05 | [身份](../src/packages/identity/session.ts)、[会话写入](../src/packages/identity/login.ts)和本人资料投影独立。修复管理页回跳，付款仍只回笔记。 | identity、loginAttempts、phone、account |
| I06–I09 | [邮件命令](../src/packages/verification/email.ts)接收结构化输入，模式由渠道模块选择。[社交登录](../src/packages/social/login.ts)返回可用方式。[头像](../src/packages/avatars/server.ts)负责键、上传、复查和清理。 | identity、social、avatar、raster-upload |
| O01–O04 | [对账](../src/packages/reconciliation/report.ts)持有渠道配置投影。[分账](../src/packages/earnings/statement.ts)在服务端选择账本。申请和审批复查邀请，治理命令固定，确认文案独立。 | reconciliation、earnings、creator、admin |
| O05–O07 | [分类](../src/packages/topics/public.ts)匹配 SQLite NOCASE，引用含归档库。支持与审核共享私有的条件写入和审计。[后台查询](../src/packages/operations/lists.ts)隐藏 Payload。 | discovery、support、admin-api |
| S01–S05 | [子站](../src/packages/subsites/create.ts)按动作列举角色权限，HTTP 按方法和路径校验输入。快照、恢复、修订和幂等保存留在私有实现。公开浏览和管理分流，测试通过工厂创建实例。 | subsite-domain、subsite-api，含同修订并发发布 |
| H01–H04、H07 | [Hono](../src/packages/http/index.ts)和旧路由共用处理器，[就绪](../src/packages/health/server.ts)、法务版本和[写入](../src/packages/ingest/server.ts)不依赖应用目录。保留旧响应和新信封的差异。 | hono、api、legal、write-api |
| X01、X03、X04、X06 | 页面不再直接访问存储。[发布证据](../scripts/release-evidence.mjs)、[清单](../scripts/backup-manifest.mjs)独立校验，Next 和 Worker 共用[角色断言](../scripts/role-check.mjs)。状态色按代码选择，删除复用确认弹窗。 | operations、admin-kbs、governance、预览脚本 |
| H05、H06、X02、X05 | 维持单一日志接收方、兼容路由和框架生成位置。复用现有 ConfirmSubmit，保留不同表单的提交协议。 | commerce、api、media、admin-kbs |

## 结论

**61 个可单独验证的机会，分成 8 组。** 其中 26 项优先处理，31 项随业务改动推进，4 项满足条件后再做。同一模块可以有多个接缝，编号代表要隐藏的一组规则。不要照编号建 61 个包。

[订单与支付](#p-订单支付与授予阅读权) · [知识库与创作](#k-知识库栏目和创作) · [阅读与发现](#r-阅读目录与发现) · [身份与账户](#i-身份账户和文件) · [运营与财务](#o-运营审核和财务) · [子站](#s-子站) · [HTTP 与兼容](#h-http法务与兼容入口) · [存储与界面](#x-存储工具与界面) · [验证方法](#临时规则验证与复核方法)

| 先做什么 | 证据 | 第一批完成的判据 |
|---|---|---|
| 拆开支付取消、授权和重试的依赖，P02–P04 | `commerce` 动态导入 `transactions`，后者导回授权函数和 SQL。重试又导回订单异常 | 两条非纯类型环消失。取消与支付同时发生时仍只接受一个终态 |
| 统一知识库版本与笔记写入，K01–K07 | [管理员实现](../src/packages/publishing/lib/admin.ts)有 9 个校验对象和 12 个导出函数，创作者另有一套转换和条件写入 | 同一业务条件只维护一次。创作者和管理员的权限差异、订单归属及会员范围仍由测试锁定 |
| 合并目录与阅读决策，R01–R05 | 栏目顺序分散在 JS 排序和多处 SQL，历史已有[跨栏翻页回归](verification.md#经验台账) | 给定同一目录，每篇的前后项都匹配。无权限的请求不取正文 |
| 将领域操作从路由移出，H01、H07、I06 | `src/lib` 有 24 条边指向 `src/app`，其中 12 条直接引用 `route.ts` | 逐条替换。新旧入口保留原状态码、字段及缓存约定 |
| 先试一个低风险接缝，I04 | 单独执行 `safeReturnTo` 已观察到新管理页地址丢失 | 允许审核过的站内目标，继续拒绝外部地址和无效路径 |

### 证据怎么读

- 深度看调用方少学了多少规则。若删除一个入口后，多个调用方必须重写同一判断、状态转换或事务顺序，它值得保留。只有转发、改名或一次性拼装时，优先留在现处。
- **A** 有循环、多个独立实现或权限与交易约束，优先做。**B** 有明确复用或测试收益，适合随该业务下一次修改。**C** 暂保留现有接缝，达到行内条件再做。优先级是设计判断，和文件大小无关。
- 表格中的短路径以 `src/lib/` 或 `src/app/(frontend)/` 为起点。入口名是建议。最后一列是迁移时应验证的可观察行为，包含待补用例。按编号在[索引](deep-modules-inventory.md)查找对应源码与现有测试。本文没有执行真实交易、迁移或浏览器流程。

## 哪些接缝已经形成

假设下列每组文件将来收在同一个包里，按含类型图统计来自组外的直接依赖。调用文件、导入边两列都排除测试。测试列只算直接导入这些文件的测试文件，经过页面和 Hono 的集成覆盖另计。这些数字估计需要协调的调用方范围，不能衡量重构收益或测试覆盖率。

| 现有文件组 | 调用文件 | 导入边 | 测试 | 如何用这些数字 |
|---|---:|---:|---:|---|
| `commerce`、`transactions`、`payment-retries`、`transaction-history` | 20 | 28 | 2 | 消环时可先保留原入口，分开迁移写入与查询 |
| `catalog`、`reading`、`account-library` | 13 | 14 | 4 | 先统一排序和阅读资格，保留三个不同调用视角 |
| `creator`、`admin-kbs` | 12 | 12 | 1 | 两组调用方没有交叉导入，适合两个角色入口共用私有实现 |
| `email-flow`、`email-verification`、`email-provider`、`sandbox-recovery` | 6 | 8 | 2 | 四个文件都有外部调用者，先收回用途判断与渠道选择 |
| `airwallex`、`airwallex-client`、`airwallex-events` | 6 | 6 | 3 | 非测试调用方已只用 `airwallex`。只需收窄底层导出，无须重写适配器 |
| `subsites/*`、`subsite-api/*` 共 9 个 TS 文件 | 3 | 4 | 2 | 只有 HTTP 和命令清单被外部业务代码直接引用。优先解决测试接缝 |
| `reconciliation`、`reconciliation-compare`、`reconciliation-airwallex` | 3 | 4 | 2 | 先处理管理页单独读取渠道配置的依赖 |
| `avatar`、`modules/raster-upload` | 3 | 3 | 1 | 图片校验已集中。应优先收回路由对 R2 的直接操作 |

## 循环依赖与跨层引用

| 实测闭环 | 形成原因与修复接缝 |
|---|---|
| `commerce → transactions → commerce` | [取消订单](../src/packages/payments/orders.ts)第 213 行动态导入 `cancelCheckout`。[交易编排](../src/packages/payments/process.ts)第 4 行导回订单规则。让上层取消入口选择渠道，支付事实和授权写入留在下层 |
| `commerce → transactions → payment-retries → commerce` | [重试](../src/packages/payments/lib/retries.ts)第 3 行导入 `OrderError`。将失败分类与错误类型放入无订单编排依赖的文件，和上一条共同消环 |
| `transactions → transaction-history → transactions` | 第 8 行转出查询，[查询实现](../src/packages/payments/history.ts)第 4 行只导入 `RefundStatus` 类型。查询和写入分别从根文件暴露，共享状态定义 |
| `auth-actions → email-flow → auth-actions` | [表单动作](../src/packages/identity/actions.ts)第 5 行调用邮件流程，[邮件流程](../src/packages/verification/email.ts)第 7 行向动作借用 `AuthState`。让结果类型归邮件用例，表单负责跳转 |

前两条共享一个动态导入，后三个交易文件加查询文件在含类型图中属于同一强连通分量。另一个分量是账户动作和邮件流程。后两条需纳入编译前依赖才能检出。检测到图上的环无法证明线上已发生初始化故障。

**24 条反向引用逐项核对**

| 来源 | 目标 | 数量 | 迁移方向 |
|---|---|---:|---|
| `api/reader` | 账户头像、资料、创建订单、发起付款、订单状态、取消的旧路由，另有记录阅读的 Server Action | 7 | I03、I09、P01、P03、P10、R04 |
| `api/catalog` | 创作者公开页接口、发现、发现事件、健康检查四个路由，以及发现目录、法务清单、法务版本、支付回执 | 8 | R06–R08、H03、H04、P10 |
| `api/creator` | 工作台路由、法务版本 | 2 | K08、H04 |
| `api/index` | 脚本写入路由 | 1 | H07 |
| `creator`、`commerce`、`email-flow`、`email-verification`、`social-accounts`、`social-http` | 法务版本 | 6 | H04 |

**10 个应用文件直接导入 `cms`**。创作者商品详情和工作台接口、管理员知识库编辑页和工作区、发现目录和事件、头像接口、阅读动作、脚本写入、站点地图。逐个移交给下表的业务入口。不要把 `database()` 换名后再次公开。

## P 订单、支付与授予阅读权

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| P01 A | `commerce.offerSource`、结算页和旧 checkout 路由都涉及期限、版本、报价、协议 | `orders/checkout.ts` 的 `quote`、`place`。写入时重新核对有效版本与价格 | 报价后换版、停售、自购、空价格不能生成错误订单 |
| P02 A | `issueGrant` 接收 SQL 片段、绑定顺序、额外语句。真实和沙盒调用方都要懂批次布局 | `confirmPayment(evidence)`。内部区分凭据，统一审计、续购起点、授权和订单终态 | 重放只发一次，续购接续原期限，写入失败全回滚 |
| P03 A | `cancelOrder` 在 `commerce` 查渠道再动态导入 `transactions` | `orders/cancel.ts` 的 `cancel`。编排层选择沙盒取消或渠道关单并查最终态 | 取消遇到已支付、重复取消、他人订单 |
| P04 A | `payment-retries`、`transactions` 共享异常、重试和人工介入含义 | `payments/recovery.ts` 的 `processDue`、`reconcileOne`。隐藏租约、退避、上限和异常映射 | 不确定结果保留核对入口，已终结订单不重复处理 |
| P05 A | `refundOrder`、`requestRefund`、`reviewRefund`、`syncRefund` 分属不同路径 | `payments/refunds.ts` 暴露申请、审核和结果同步。单独隔离旧沙盒直退 | 审核编号过期拒绝，处理中不撤权，退款确认与撤权同批成功 |
| P06 A | `adminQueue` 与 `scripts/ops-release.mjs` 的 `businessSql` 分别识别停滞交易 | `payments/attention.ts` 返回原因、时间和可执行动作。独立脚本可共用行为样例 | 会话正常、重试停止、超时和人工复核四类在两端口径一致 |
| P07 B | `readerOrders` 后再按编号合并 `buyerRefunds`，管理侧单独加载事件。页面和 Hono 走不同导出路径 | `orders/reader.ts` 与 `orders/admin.ts` 返回各自的列表和详情，分离 `RefundStatus` | 空页、不属于当前读者的记录、内部备注隔离 |
| P08 A | `guest`、`order-proof`、`auth-actions.lookupOrders`、`api/reader` 分担手机号、凭证用途和查单条件 | `guest-orders/proof.ts` 提供查单、支付确认和阅读资格，签发细节留在内部 | 支付证明不能冒充登录，阅读证明不能继续付款或延长有效期 |
| P09 B | `airwallex.ts` 转出底层 GET、金额转换和事件验证，账单端也要懂渠道细节 | `airwallex/checkout.ts`、`refunds.ts`、`events.ts`、`statement.ts`。隐藏请求、翻页、原始响应校验 | 账号、币种、金额、事件对象不匹配时均拒绝入账 |
| P10 B | `payment/start`、`payment/receipt`、旧 payment 路由、二维码和成功页共用查询与跳转规则 | `payments/status.ts` 返回已知结果、待核实状态和下一步，页面控制跳转 | 查询失败不误报成功，重复订单参数和非笔记返回地址被拒绝 |

## K 知识库、栏目和创作

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| K01 A | `creator.productFields`、`admin-kbs.settings`、`api/creator` 和两套表单分别处理字段与价格 | `publishing/draft.ts` 区分原始表单、分为单位的已校验草稿和公开资料 | 两端金额精度、空白、长度、零价格一致。封面和创作者归属有独立权限 |
| K02 A | `saveProduct`、`editAdminBase`、`reviewVersion` 分散实现快照、去重、送审和生效 | `publishing/review.ts` 暴露保存、送审、决策。包内共用版本转换 | 并发送审只产生一份，驳回不覆盖生效版，旧表单失败 |
| K03 A | `setSale`、`adminSale`、`govern`、`archiveBase` 都能影响销售 | `publishing/sale.ts` 分别暴露主动销售、平台停售和恢复。统一校验可售版本 | 解除强制停售或恢复不自动上架，禁用创作者无法借另一入口开售 |
| K04 A | `creator.saveNote`、`saveAdminNote`、`withdrawNote`、`deleteAdminNote` 和脚本写入策略不同 | `notes/author.ts`、`notes/admin.ts` 共享发布状态与阅读范围规则。分别保留草稿权限 | 会员正文不能因更新转公开，已发布草稿与直接更新不混用，撤回按原授权处理 |
| K05 B | `adminSections`、`saveSection`、`deleteSection` 与笔记写入各自校验库归属。单项 GET 取整表再查找 | `sections/admin.ts` 提供列表、单项、改名排序、删除和归栏。保留数据库约束 | 同名、跨库、非空删除拒绝。删除空栏不丢笔记 |
| K06 A | 回收站影响后台列表、创作者、脚本、阅读及统计。已有 L29 | `publishing/archive.ts` 提供移入、恢复、状态投影。公开、可编辑和可读分别判断 | 删除前后与恢复后逐项比较筛选、计数、订单及有效订阅 |
| K07 B | `api/admin-kbs` 既选校验对象又拼 `updatedAt` 和操作参数，普通编辑和删除条件不同 | `publishing/admin.ts` 按操作接收有类型的命令，内部绑定目标、版本、原因及确认 | 伪造操作人、缺确认、旧版本、跨库均不写且无成功审计 |
| K08 B | `api/v1/creator/dashboard` 计算同库上线进度，`api/creator` 和创作者商品页另查产品及笔记 | `publishing/workspace.ts` 返回当前创作者工作台和单库详情 | 两个未完成产品不能合成已完成，已归档和他人草稿不出现 |
| K09 A | `admin-kbs.mutate`、`creator.transitionEvent`、`admin-moderation.audit` 与 `govern` 的批次顺序有差异 | 在各模块内封装有条件写入与审计，提取共同测试。仅共享同语义的实现 | `changes()`、新增编号、触发器与审计失败回滚同时用 SQLite 和隔离 D1 验证 |

## R 阅读、目录与发现

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| R01 A | [知识库页](../src/app/(frontend)/kb-profile/[id]/page.tsx)和 [Hono 目录](../src/packages/http/lib/catalog.ts)都组合作者、目录、本人、访客授权和期限 | `catalog/detail.ts` 返回公开详情与阅读资格，页面另传用户指定的继续阅读目标 | 同一身份取得相同目录和权限，站外或跨库目标不变成继续阅读 |
| R02 A | `listNotes` 在 JS 排序，`neighbor`、`publicNoteOffer`、`adminNotes` 各写排序条件 | `directory/read.ts` 统一目录、相邻项、首篇会员项的顺序。各查询保留自己的可见范围 | 空栏、同序、未分栏、限制、单篇、跨栏双向及首尾边界 |
| R03 A | `noteAccess`、`noteMetadata`、`deliveryFor` 已分步核验。外部仍可取得完整访问上下文 | `reading/note.ts` 暴露读取、公开元数据与最小资格判断，隐藏正文查询和二次校验 | 预览请求不查正文，判断后版本改变则放弃，爬虫看不到隐藏字段 |
| R04 B | [记录阅读](../src/app/(frontend)/kb-note/[id]/actions.ts)直接写 D1，Hono 引用动作，书架另查最近阅读 | `reading/progress.ts` 的 `recordOpen` 和 `resume`。动作和 Hono 均调用此处 | 仅实际打开才记，公开试读不能覆盖会员进度，跨设备旧时间不得倒写 |
| R05 A | `activeGrant`、`guestGrant`、`getBase`、`noteAccess` 和书架分别处理授权时间、撤回与归档 | `access/reading.ts` 根据读者身份、凭证、笔记状态和时间返回受限、预览、全文或不可见 | 生效含起点不含终点，撤回前已授权者可读，退款即失效。访客不继承账户身份 |
| R06 B | `_discovery/catalog` 混合查询规范化、展示链接、统计、排序和加载上限 | `discovery/search.ts` 返回筛选结果、分类和下一步。链接生成留在应用 | 301 项在第 50 页不误报总数，失效分类与无关键词结果提示分开 |
| R07 B | `_discovery/events` 发事件，`api/discovery/events` 自行解析限长流、校验、限频及关联可见库 | `discovery/events.ts` 接收事件，私有化读流与原子预算写入。客户端入口只共享名称和字段 | 过大或未知事件不写，第 121 次同窗口请求不增加记录，隐藏库不关联 |
| R08 B | 作者页、公开创作者路由和 `sitemap` 都筛选公开内容并处理作者资料 | `catalog/public.ts` 暴露作者卡片和可索引资源两种投影。隐藏作者关联、分批读取 | 停售、禁用、撤回、会员正文四种情况逐项对比可发现、可索引、可阅读的差异 |

## I 身份、账户和文件

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| I01 B | `auth.viewer`、`requireRole`、Hono `session` 和旧路由重复处理身份，响应方式各异 | `identity/session.ts` 返回当前身份与角色判断。Next 负责跳转，HTTP 负责状态码 | 匿名、禁用、角色不符分别验证。保留写入事务中的管理员复核 |
| I02 A | `identity-operations` 负责认证和会话，`auth-actions`、`identity-http`、社交登录各自衔接 | `identity/login.ts` 暴露登录、退出和完成已验证登录，隐藏会话写入 | 登录失败计数不回退，退出后旧会话不可用，未同意不建立会话 |
| I03 B | 资料、注销和 `me` 分散在表单动作与旧接口，Hono 再转调 | `account/profile.ts` 暴露本人资料、更新与注销。将凭据校验、清理和公开字段收回 | 只能操作本人，注销资格和确认条件不放宽，详情不泄漏私有字段 |
| I04 A | `identity.safeReturnTo` 手写路由表与新管理页脱节，支付另有更窄的 `notePath` | `navigation/return.ts` 分开登录回跳、付款回跳，提供合法站内目标构造函数 | 见下方实测。明确新建、详情和选项卡应否保留。外站、控制字符和登录循环继续拒绝 |
| I05 B | `normalizeEmail`、`normalizePhone`、`phoneEmail`、旧账号查找与游客买家创建在多个入口拼接 | `identity/addresses.ts` 提供规范地址和旧账号匹配。游客解析只返回下单身份 | 无效地址、保留后缀、重复手机号和并发创建，买家编号不等同身份凭证 |
| I06 A | `email-flow` 引入动作类型，Hono 将 JSON 转 FormData，动作与流程都要懂跳转 | `verification/email.ts` 接收用途和申请或核验命令，返回已发送、成功或失败。移出 `AuthState` | 注册、绑定、找回用途不可混用，过期与重复核验拒绝，动作和接口的结果可对照 |
| I07 B | 邮件模式、沙盒手机号恢复、页面可用状态及验证码发放分散 | `verification/channels.ts` 返回可用方式并选择真实或沙盒适配器 | 线上配置缺失不显示模拟码，沙盒只影响隔离账户，重置后会话失效 |
| I08 B | `social-http`、`social-accounts`、`social-provider` 和 `SocialLogin` 各自了解阶段与提供方 | `social/login.ts` 暴露可选渠道、开始、回调和完成绑定。隐藏交换协议与状态保存 | 重复回调、账号冲突、绑定本人及未同意时拒绝，保留不同提供方验证 |
| I09 B | [头像路由](../src/app/(frontend)/api/v1/account/avatar/route.ts)直接取 R2、拼 key、复查图片。`avatar` 与 `raster-upload` 已包含部分规则 | `avatars/server.ts` 暴露本人读取、替换、删除、版本 URL。保留已有图片解析实现 | 分块超限、伪造格式、私有缓存、删除与注销清理。不要把任意存储键交给外部 |

**I04 的函数实测**。通过项目已有 `tsx` 直接调用 [safeReturnTo](../src/packages/identity/addresses.ts)。[管理页](../src/app/(frontend)/admin/kbs/[id]/page.tsx)第 338 行传入带编号的路径，[requireUser](../src/packages/identity/session.ts)第 19 行会处理它。下表只验证函数返回值，未模拟浏览器会话过期。是否保留未保存表单或查询参数需另定。

| 输入 | 当前输出 |
|---|---|
| `/admin/kbs` | `/admin/kbs` |
| `/admin/kbs/new` | `/account/library` |
| `/admin/kbs/42?tab=notes` | `/account/library` |
| `/legal/privacy` | `/legal/privacy` |
| `/legal/terms` | `/legal/terms` |

## O 运营、审核和财务

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| O01 B | 管理页直接读取 `reconciliation-airwallex`，比对实现依赖其账单类型 | `reconciliation/report.ts` 暴露可对账日期、发起、查询、复核。标准账单行归对账模块 | 北京时间日界、翻页、币种精度、异常响应与重复复核 |
| O02 A | `earnings` 兼有金额格式、约定、对账单和登记。创作者、管理页与 Hono 各传沙盒标记 | `earnings/reader.ts` 和 `earnings/settle.ts` 封装账本范围、结算游标、凭据及冲销 | 旧订单沿用当时比例，退款反向记录，相同凭据不重复结算 |
| O03 B | `requestCreator`、`setTerms`、`govern` 分管邀请、申请和审核。页面知道先后条件 | `creators/onboarding.ts` 暴露可申请状态、接受约定、审核。写入时校验最新邀请 | 无邀请、过期邀请、重复审批、并发停用 |
| O04 B | `governance` 以固定命令映射条件写入，`admin/workspace` 与 `admin/actions` 另维护命令与确认文案 | `governance/commands.ts` 提供动作描述和执行入口。SQL 和受影响账户约束保持私有 | 同一命令重复执行不多记审计，停用后会话撤销，解除停售不自动上架 |
| O05 B | `admin-moderation` 的分类元数据与发现页 `publicCategories` 各自认识名称、别名和引用 | `topics/admin.ts`、`topics/public.ts` 共享名称等价和引用规则。与库内栏目分开 | 已引用分类不能错误删除，停用、空分类和别名冲突不抢占旧链接 |
| O06 A | `support` 直接引入 `admin-moderation` 的 `reviewStatements` 和审计，读者与管理员共用票据查询 | `support/reader.ts`、`support/review.ts` 提供提交、答复、查询。保留订单与笔记两类对象的差异 | 目标归属、旧状态冲突、内部备注隔离、回复与审计同批，回复不自动退款 |
| O07 B | 后台 `adminList` 直接返回 Payload 给页面，旧管理接口另写查询和统计，Hono 再适配 | `operations/users.ts`、`bases.ts`、`orders.ts` 按资源给出列表和筛选结果，保留导出上限 | 过滤后分页与全局统计分别断言，回收站、已注销用户和资金单位保持一致 |

## S 子站

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| S01 A | `service`、`domain`、`d1-repository` 和 `subsite-api/schemas` 各自认识命令及角色。`action: string` 与任意字段组合流入仓储 | `subsites/manage.ts` 接收按动作区分的命令，内部转换为持久化操作。身份从会话取得 | 不匹配的命令和载荷在入口拒绝，成员、所有者、平台管理员权限分别验证 |
| S02 B | `snapshot`、`restore`、`validate`、`validateSubsiteDraft` 与发布写入共同维护版本规则 | `subsites/publish.ts` 提供校验、发布、恢复。隐藏草稿引用及快照格式 | 导航循环、首页缺失、引用失效不能发布，恢复后不污染旧快照 |
| S03 A | D1 实现同时计算请求摘要、处理已执行命令、比较修订号、写审计与版本 | `subsites/manage.ts` 返回已执行、重放、冲突或拒绝，内部保证一次逻辑提交 | 同键同请求可重放，改载荷拒绝，两个发布竞争同一修订号至多一个成功。并发发布需补专项验证 |
| S04 B | `subsiteRequest` 同时处理公开页、访问记录和管理，Hono 与旧路由共用 | `subsites/public.ts` 提供已发布快照和浏览记录，`manage.ts` 专管授权编辑 | 下线后公开访问关闭，草稿不外泄，页面编号必须属于目标站 |
| S05 B | [领域测试](../tests/int/subsite-domain.int.spec.ts)直接导入 D1 仓储，[接口测试](../tests/int/subsite-api.int.spec.ts)借用仓储类型并替换工厂 | 用根文件 `subsites/create.ts` 构造可测试的公开接口，夹具提供数据。只在确有第二个适配器时公开最小适配约定 | 同一批用例验证真实临时 D1 与测试适配器的可见结果，外部测试不引用 `lib/` |

## H HTTP、法务与兼容入口

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| H01 A | Hono 从 12 个旧路由取处理函数，部分需要伪造路由上下文或先解包 Response | `http/v2.ts` 保留路由挂载。旧路由与 Hono 各自解析请求，共用按业务命名的入口。先试创作者公开资料 | 同一输入在两版保留各自响应结构。新路由不再导入旧 `route.ts` |
| H02 B | `account-api`、`api/http`、旧 `orderResponse`、`adapt` 和子站各有响应约定 | `http/result.ts` 区分旧扁平 JSON、新版信封、空响应、二进制。只共享确实一致的部分 | 204、头像响应、请求编号、缓存头、错误码、支付跳转字段逐项比较 |
| H03 B | `account-api.isReady` 检查数据库结构，存活、就绪、版本入口及脚本分别消费 | `health/server.ts` 只暴露存活和就绪结果，能力清单在内部维护 | 已迁移空库通过，缺栏目表或补偿字段返回未就绪，存活检查不访问库 |
| H04 B | `legal/version` 被 8 个库文件引用，法务清单还支撑页脚、路由、站点地图和 Hono | `legal/version.ts` 和 `legal/documents.ts` 分开。仅需同意版本的模块不加载全文。`site-origin` 保持独立 | 旧协议确认与当前新提交分开，页面、站点地图、接口的条目一致 |
| H05 C | `transaction-log` 同时接收交易、注册和登录事件，当前单一实现已限制可记录字段 | 新增第二个日志接收方或不同事件字段时，再按领域提供类型受限的事件入口 | 未允许的字段或编号不能写入日志，原交易失败告警仍可识别 |
| H06 C | `retired-api` 已被 21 个非测试文件引用，旧版、新版和停用 HTML 各有表现 | 保留薄路由。仅在继续批量退役时引入路径与方法契约表驱动测试 | 区分彻底退役与仍有兼容行为的路由。保留原 410 格式与可用方法 |
| H07 A | [脚本写入路由](../src/app/api/v1/write/route.ts)集成鉴权、校验、用户、笔记、评论写入。v2 引用该文件 | `ingest/server.ts` 接收受信命令，内部按对象写入。脚本认证与站内会话保持分离 | 读回数据库核对会员属性、时间和目标库，拒绝归档库，回执不泄漏正文 |

## X 存储、工具与界面

| 编号 | 现状与实现细节 | 建议公开接口 | 验收重点 |
|---|---|---|---|
| X01 B | `cms` 有 41 个非测试直接调用文件，调用者能取原始 Payload、D1 或 R2。存储还受本地代理生命周期约束 | 先把 10 个应用文件的查询收进对应模块。`storage/server.ts` 只供存储适配器和初始化使用 | 初始化次数、角色核验、并发写入与 Worker 重启。避免新增全站通用 CRUD 接口 |
| X02 C | Payload 集合、配置、生成类型、后台入口和迁移由框架约定关联 | 文件保留原位。仅在持续出现字段漂移时增加按领域组织的存储契约测试，公开经过投影的业务类型 | 迁移前后旧数据、外键和回退保护。生成文件可重新生成，历史迁移不重排 |
| X03 B | `ops-release.mjs` 将准入、证据、业务指标与命令执行放在一起，`ops-recovery.mjs` 处理清单与恢复 | 在脚本目录保留独立的准入和清单判断，命令入口负责环境与外部写入。避免把发布工具打包进应用 | 通过与拒绝都用离线样例覆盖，证据绑定候选提交，不调用生产发布 |
| X04 B | `verify-preview.mjs`、`wf-worker.sh` 与浏览器夹具分别组织登录、角色、临时数据和探测 | 两种环境共用无副作用的场景断言。启动、数据准备、会话存储及清理由各运行环境负责 | 同一权限正反例在 Next 与 Worker 验证，保持离线、重启和上传白名单检查 |
| X05 C | `ConfirmSubmit`、`CreatorForm`、支付提交、页面外壳和样式已有专用入口 | 只在确认、提交中、失败保留输入等状态再次重复时抽取 `forms/client.tsx`。保留各页面文案与加载布局 | 键盘焦点、防重复提交、320 像素布局、前台英文和后台中文 |
| X06 B | `admin/workspace` 通过中文状态文本选颜色，知识库编辑页另外管理删除确认、等待和失败状态 | `admin-ui/status.ts` 接收状态码，`admin-ui/confirmation.tsx` 统一危险动作交互。业务校验留给写入模块 | 改文案不改变颜色语义，未确认不能删除，网络异常保留输入和核对提示 |

**X00 保留项**。`cn`、`site-origin` 等小函数已足够明确。`catalog-cache.ts` 是 `src/lib` 与 `src/modules` 中唯一没有检测到仓内直接导入的文件，先核对是否仍需要，暂不为它建包。根构建配置、生成物、历史迁移、路由约定、样式和静态资源不因目录层级独立成包。

## 建议的迁移顺序

1. **先验证接口**。选 I04 或 R02 做小范围试点。迁移前冻结正反例，两个调用方改走相同入口后删除重复判断。第一批最多选一个业务模块。
2. **拆环并固定目录约定**。先提取 `RefundStatus`、邮件结果、订单异常，再调整取消编排。将消环与改变交易规则分开。默认图和含类型图都应重新检查。
3. **收回高风险写入**。K01–K09、P01–P09 优先按一条命令切换，保留旧入口作为适配器。按实际 D1 批次验证审计、并发与授权，不用内存测试推断全部结果。
4. **逐项移除跨层依赖**。按上表 24 条反向引用逐一核销。先处理法务版本和公开查询，再处理身份、支付与脚本写入。子站作为独立迁移批次。
5. **最后决定是否启用强制检查**。扫描时没有 `src/packages/` 和仓库级 dependency-cruiser 配置。若以后正式接入，按 `src/packages/<name>/` 单层组织，根文件可有多个小入口，`lib/`、`tests/` 及其余子目录对外私有。避免从一个 index 转出全部实现。检查要覆盖应用、脚本与外部测试，不能只扫新包目录。

## 临时规则验证与复核方法

本次使用 pnpm 11.29.1、dependency-cruiser 18.9.1、TypeScript 5.7.3，工具安装在临时目录。以用户提供的 `setup-ts-deep-modules` 配置为基准，包根为 `src/packages`。模板的五条错误规则把应用与包间访问分别处理，并额外限制生产代码引用测试夹具。

| 隔离样本 | 实测结果 |
|---|---|
| 包入口引用本包实现，应用与另一个包经根入口访问 | 退出 0 |
| 本包测试直接引用 `../lib/impl` | 退出 1，`tests-through-entrypoints` |
| 撤掉违规导入 | 退出 0 |
| 应用通过 `@/` 直达实现，另一个包用相对路径直达实现 | 各退出 1，分别命中 `entrypoint-boundary-from-app`、`entrypoint-boundary-across-packages` |
| 实现反向引用入口形成环，生产入口引用测试夹具 | 各退出 1，分别命中 `no-circular`、`tests-folder-is-private` |
| 测试使用本包夹具、其他包的根文件 | 各退出 0 |
| 仅以 `import type` 引用内部类型 | 原模板退出 0。临时启用 `options.tsPreCompilationDeps = true` 后退出 1，命中 `tests-through-entrypoints` |
| 真实工作树，错误报告模式 | 原模板退出 2，含类型配置退出 4。均为上文列出的环，尚无真实新包可触发目录规则 |

**扫描时的工程限制（已处理）**。当时的 [Vitest 配置](../vitest.config.mts)只发现 `tests/int/**/*.int.spec.ts`，技能示例 `tests/example.test.ts` 不会自动执行。当时的 [Ubuntu 快照](../scripts/wf-ubuntu.sh)排除点文件，直接放根目录的 `.dependency-cruiser.cjs` 不会随快照上传。实施时已增加包内测试发现、单个点文件白名单和 [检查入口](../scripts/wf-check.sh) 调用的 `typecheck` 边界检查。

**统计口径**。取 `git ls-files --cached --others --exclude-standard` 列出的 `\.[cm]?[jt]sx?$` 文件。共 291 个，其中 `src` 231 个，测试与夹具 47 个，脚本 6 个，根配置和声明 7 个。含类型扫描全部找到，仓内相对路径及 `@/` 未解析数为 0。另在附录登记 15 个源样式、公共主题、5 个 Shell 脚本与 3 个迁移快照。第三方包、框架生成目录、静态资源和构建输出不计入仓内依赖数。部分第三方路径未解析，未据此判断包是否可运行。

- 用同一份工作树、项目 `tsconfig.json` 和技能配置分别扫描两次。输入为 `src tests scripts *.config.* vitest.setup.ts cloudflare-env.d.ts`。用 `-T err` 确认错误和退出码，用 `-T json` 读取模块与依赖。第二次只打开 `tsPreCompilationDeps`。这两种输出模式的退出行为不同。
- 两端都在清单内的有向文件对去重后，默认图 715 对，含类型图 749 对，增加 34 对。其中 591 对在 `src` 内部，126 对由测试指向 `src`。应用和脚本通过约定、HTTP、SQL、配置或字符串联系的行为还需人工核对。
- 另查测试中直接传入 `@/` 字符串的 `vi.mock`、`vi.doMock`、`vi.importActual`、`vi.unmock`，得到 56 对测试文件与目标文件的关系，其中 18 个文件替换 `cms`，17 个替换 `auth`。这些与导入边可能重合。高频替身是评估接缝的线索，不能直接推断测试质量。
- 快照指纹 `ff17017c40839cfb2ba4371c89057c3b3382268bf41a3a8cdf3587654d7a5c39`。将 291 个相对路径按字符升序排列，逐一拼接 UTF-8 路径、零字节与文件 SHA-256 的原始 32 字节，对整体计算 SHA-256。这样可以区分同一提交上的未提交变更。

**仍需人工判断**。权限是否应合并、旧客户端需要哪些兼容字段、各渠道是否真的可互换、何时需要第二个适配器，都无法由导入图决定。索引完整覆盖这份工作树的脚本清单，61 项是按可独立验证的业务行为划分的设计建议。静态扫描无法穷尽所有等价拆法，亦不能证明重构后行为已保持一致。
