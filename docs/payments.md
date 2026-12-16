# 收款与退款操作手册

## 接入前

确认商户已开通人民币收款、适合读者的支付方式、原路退款和托管收银台。核对每个价格的最低金额。Airwallex 把 [Checkout Session](https://www.airwallex.com/docs/api/checkout/checkout_sessions/create.md) 标为 Beta。上线前在对应商户实测可用性、收银台域名和退款。

1. 先在隔离副本按[本地运行](../README.md#本地运行)迁移和初始化。既有数据库先备份。按[迁移顺序](../src/migrations/index.ts)执行，包含[商户绑定](../src/migrations/20261218_030000_airwallex.ts)和[渠道切换](../src/migrations/20261218_040000_channel.ts)。模拟、预生产和正式环境各用独立数据库、账户和密钥。
2. 在服务端配置下表的变量。给商户密钥开通 `Checkout > Checkout Sessions` 和 `Payments > Payment Acceptance` 的读写权限。客户端凭据、访问令牌、收银台完整网址和通知密钥都不要写入仓库、日志或工单。
3. 在 Airwallex 的 Developer → Webhooks 为本环境和收款账户配置 `POST /api/payments/airwallex/webhook`，启用签名。API 和通知都用 [2026-08-21 版](https://www.airwallex.com/docs/api/versioning.md)。订阅下方三组事件。

| 服务端变量 | 用途 |
| --- | --- |
| `OKB_ENV` 和 `AIRWALLEX_ENV` | 预生产设 `staging` 和 `demo`，使用 `api.sandbox.airwallex.com`。生产设 `production` 和 `prod`，使用 `api.airwallex.com`。不可混用 |
| `OKB_SITE_URL` | 站点来源。生产、预生产要求 HTTPS。回跳使用同一个域名和端口 |
| `OKB_LOCAL` 和 `OKB_SANDBOX` | 只有本机开发开启 `OKB_LOCAL=1`。本机可用 `OKB_ENV=local` 和 `AIRWALLEX_ENV=demo`。本机模拟付款另开 `OKB_SANDBOX=1`，该开关会关闭 Airwallex。Worker 不能模拟付款 |
| `AIRWALLEX_ACCOUNT_ID` | 收款账户编号。登录时指定 `x-login-as`。新订单在 `payment_ledger.channel_scope` 保存环境和账户编号。切换商户后不会用新账户处理原单 |
| `AIRWALLEX_CLIENT_ID` 和 `AIRWALLEX_API_KEY` | 当前环境的服务端凭据。按[登录接口](https://www.airwallex.com/docs/api/authentication/api_access_token/login.md)换取有期限的访问令牌 |
| `AIRWALLEX_WEBHOOK_SECRET` | 当前端点的签名密钥。每个环境单独配置 |
| `OKB_RECONCILE_SECRET` | 内部任务专用随机密钥，至少 32 个字符。每个环境单独生成，仅调度器和对应服务端持有 |

- [收银台](https://www.airwallex.com/docs/api/checkout/checkout_sessions.md)订阅 `checkout_session.created`、`checkout_session.completed`、`checkout_session.cancelled`。
- [支付](https://www.airwallex.com/docs/api/payments/payment_intents.md)订阅 `payment_intent.succeeded`、`payment_intent.payment_failed`、`payment_intent.cancelled`。
- [退款](https://www.airwallex.com/docs/api/payments/refunds.md)订阅 `refund.received`、`refund.accepted`、`refund.settled`、`refund.failed`。

[通知入口](../src/app/api/payments/airwallex/webhook/route.ts)按[官方验签方法](https://www.airwallex.com/docs/developer-tools/webhooks/listen-for-webhook-events.md)把毫秒时间戳与原始正文直接拼接，核对 HMAC-SHA256 十六进制签名。允许前后 5 分钟偏差，正文最多 1 MiB。核对商户后再按事件编号去重。收到有效事件时仍向渠道查原单，处理成功返回 HTTP 200。

Stripe 历史订单和原授权保留，只读。切换前在原商户核实未结订单、未过期的付款链接、在途退款和预期通知。新渠道不会接收旧通知，也不会为旧单发起收款、取消、退款或补偿。切换后收到旧单问题时，通过售后核对原渠道流水与历史审计。

启用收费前，完成[创作者签约和历史订单核查](earnings.md)。日终通过[渠道对账](reconciliation.md)核对支付、退款、余额变动和手续费。

## 核账顺序

1. 读者在首页点「免费试读」，读完公开笔记后点「订阅知识库」。首次购买先注册。登录后核对商品、期限和价格，再去收银台。新单记录当时的[协议版本](../src/app/(frontend)/legal/version.ts)。旧版待付订单不能新发起支付。已进入渠道的付款按原记录核对。支付完成后点「开始阅读」。换手机后用相同手机号和密码登录，在「我的知识库」点「继续阅读」。续读保存到上次打开的笔记。
2. 运营人员在 `/admin/orders` 按订单号搜索，展开「交易明细」。对照商品版本、买家编号、人民币金额、支付时间、Airwallex 结账会话、支付编号和阅读起止时间。支付时间是平台确认时间。后台按北京时间显示。续购可能从未来开始。
3. 读者在「我的订单」申请全额退款并说明原因。管理员从「待审核与异常」打开订单，在「审核退款」填写读者可见的审核意见。管理员不能审核自己的订单。拒绝后允许重新申请。批准会向原支付发起全额退款。审批后到退款成功前，本单按原期限保留权益。
4. 在渠道核对退款编号、原支付编号、币种、金额和状态。[渠道退款](https://www.airwallex.com/docs/api/payments/refunds/retrieve.md)为 `RECEIVED` 时继续等待。`ACCEPTED` 表示支付机构已接受，可视为完成。`SETTLED` 表示已列入结算报告。后两种状态下，后台应显示「已退款」、收回时间和退款审核记录。银行入账时间由渠道决定。其他订单和已有续购起止时间保持不变。

## 定期核对

调度器经授权启用后，建议每 5 分钟向同一环境的[内部入口](../src/app/api/internal/payments/reconcile/route.ts)发送 `POST /api/internal/payments/reconcile`。请求头为 `Authorization: Bearer <任务密钥>`，无需正文。入口本身不会启动调度。获准后可在独立调度器注入对应环境的 `OKB_ENV`、`OKB_SITE_URL` 和 `OKB_RECONCILE_SECRET`，调用 `node scripts/ops-release.mjs reconcile`。每次只发一次请求。退出 0 表示未发现需转人工的任务，1 表示有订单转人工，2 表示执行失败或回执无效。发生超时先核实本轮结果。请勿在浏览器、网址或日志中填写密钥。

- HTTP 200 返回本轮领取数 `processed`、已确认数 `resolved`、等待下次查询数 `deferred` 和需人工核对数 `manual`。每轮最多领取 4 单。监控连续满批、人工核对数和最早的逾期记录。HTTP 401 时检查任务凭据。HTTP 503 时检查密钥、Airwallex 配置和数据库迁移，查看日志 `payment.reconciliation_unavailable`。
- 首次检查安排在开始结账或批准退款 5 分钟后。每笔订单由数据库锁定 60 秒。单次渠道请求最多等待 10 秒。未决订单的下次间隔依次为 5、10、20、40、80、120 分钟，之后保持 120 分钟。每个阶段最多查 18 次，仍未解决则转人工。实际检查时间还取决于调度频率和积压量。
- 支付补偿只查询原单。系统以分保存 CNY。创建时把 990 分按 9.90 元传给 `line_items[].price.unit_amount`。只跳转到官方 HTTPS 收银台 `checkout.airwallex.com/pay`，测试环境另允许 `checkout.sandbox.airwallex.com/pay`。从成功链接和返回按钮都回到 `/payment/qr` 查单。
- [收银台](https://www.airwallex.com/docs/payments/integration-options/web-checkout/checkout-session/quickstart.md)处于 `ACTIVE` 时可继续支付，未完成的会话通常 1 小时后过期。`COMPLETED` 后按 `payment_intent_id` [查支付](https://www.airwallex.com/docs/api/payments/payment_intents/retrieve.md)。核对商户、会话、订单号、支付流水、人民币金额和可用的实收金额，只有 `SUCCEEDED` 才发放授权。异步失败时保留异常，暂停自动查询。再次查到未付款时保留原因。迟到的成功通知仍可补发一次授权。
- 本站只处理已批准的原路全额退款。已有退款编号时只查该笔。缺少编号时按原支付编号列出退款，只有唯一且完全匹配的退款才可采纳。结果为空时，必须仍在批准后 23 小时内且未转人工，才能用相同的 `request_id` 重试。23 小时是本站重试上限。遇到多笔退款、部分退款、其他商户、不明状态或 `FAILED`，保留权益并转人工。未审核、已拒绝或已失败的退款不会自动重发。
- 在 `/admin/orders` 查看「待审核与异常」和交易明细。自动核对记录以 `retry.` 开头。任务中断后，下一轮可重新领取已过锁定期的订单。需要暂停时停用对应调度入口，保留签名通知和人工查单。恢复前先核对未完成记录和原渠道结果。

## 异常处理

在服务端日志中按 `transaction.failed` 查注册、登录、下单、查询、取消、审核和对账失败。日志只记操作类型和符合格式的订单号。没有订单号时，结合操作时间和类型定位。不要把手机号、密码、退款文字、密钥或完整渠道响应复制到工单中。注册未完成时核对号码，已有账户直接登录。登录仍失败时请联系运营核对账户状态，禁止根据未验证的号码转移订单。

| 现象 | 处理方式 |
| --- | --- |
| 下单或支付页超时 | 回「我的订单」查原单，避免重复购买。存在支付单时由读者重新查询或由运营点「对账与补偿」。未保存会话号时，系统在开始结账前后各 5 分钟内按商户列出会话，最多 5 页，查找唯一匹配的 `metadata.reference`。找到后回查原单，不另建会话。没有找到时，核对 `payment_intent_data.merchant_order_id` 和结账时间，重送原通知。超过查询范围或有多笔结果时转人工。 |
| 付过款但暂时不能读 | 先查原单和渠道实收。查单会重新核对同一笔支付并补发缺失的整次确认。若支付状态与授权已不一致，保留现场，按支付编号检查数据库和审计。再核对登录账户、起止时间、内容限制及账户状态。 |
| 取消与支付同时发生 | 已建立会话的订单只能在渠道确认会话为 `CANCELLED` 或 `EXPIRED` 且没有支付流水时取消。重新查原单。若支付成功，走正常退款审核。 |
| 退款处理中或网络超时 | 先查原退款。已有退款编号时对账只查询该编号。缺少编号时，管理员对账和定期任务遵循相同的[重试条件](#定期核对)。结账和退款的 `request_id` 分别为 `okb-checkout-订单号` 和 `okb-refund-订单号`。超过 23 小时后仍可查原交易、重送原通知，禁止重发未知写入。 |
| 金额、币种、编号不一致，渠道明确失败或状态倒退 | 保留原记录和现有权益，不手工改订单或发放授权。按原支付编号联系商户支持，查清退款去向、失败原因或争议。修复配置后重新查询。已失败的退款不会自动另建一笔。渠道外单独操作、部分退款和拒付需人工核对。 |
| 通知被拒绝 | HTTP 400 时检查签名密钥、原始请求正文、环境及服务器时间。HTTP 413 时检查正文大小。HTTP 503 时检查数据库、商户、渠道可用性和事件编号。恢复后从渠道重送原事件，核对订单和唯一授权。签名无效的通知只写运行日志。缺少订单号的有效通知保存在 `payment_events`，按事件编号在渠道排查。 |
| 用户称未收到退款 | 先核对原支付与退款编号，查渠道的到账预计日期、退款失败和撤销记录。如已撤权后渠道回查变为失败，系统记录异常，保留原退款与撤权审计。联系渠道确认最终资金去向，再由运营核实权益。不要凭截图重复退款。 |
| 数据库故障 | 查看运行日志中的 `payment.storage_unavailable` 和 `payment.notification_failed`。先恢复数据库，再重送渠道事件。退款状态、订单和撤权写入一起回滚。已批准而未完成的退款可从队列继续对账。 |

## 验收范围

运行[交易测试](../tests/int/commerce.int.spec.ts)、[适配器测试](../tests/int/airwallex.int.spec.ts)、[试运营恢复测试](../tests/int/pilot-acceptance.int.spec.ts)、[支付页面测试](../tests/int/payment-pages.int.spec.ts)和[跨设备流程](../tests/e2e/buyer-journey.e2e.spec.ts)。本机测试替换外部网络响应，浏览器测试使用模拟支付。二者都不能证明真实到账。

在接入商户后，先在独立的 Airwallex 测试环境验证托管收银台、支付失败、3D 验证、取消、签名通知和原路退款。在获得真实资金操作授权后，再用允许的金额完成一笔付款和原路退款。核对商户支付、退款、读者实收和本地审计，保留脱敏的订单号、金额、时间和渠道结果。不能只用支付成功页面作为到账证据。
