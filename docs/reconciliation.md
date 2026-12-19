# 空中云汇渠道对账

管理员在 `/admin/reconciliation` 按北京时间核对**已结算**的空中云汇流水与本地支付、退款。[重复对账和复核测试](../tests/int/reconciliation.int.spec.ts)逐行核对操作前后的订单和支付流水。不会收款、退款、发放权限或改动分成。旧 Stripe 批次仍按原渠道和原金额口径显示。

## 开始前

1. 按[收款与退款操作手册](payments.md)配置商户、站点和环境，关闭模拟支付。执行包含[对账表](../src/migrations/20261217_030000_reconciliation.ts)、[商户范围](../src/migrations/20261218_030000_airwallex.ts)和[批次渠道](../src/migrations/20261218_050000_reconciliation.ts)的迁移清单。有空中云汇批次时不能回退移除渠道列。
2. 复用 `AIRWALLEX_ENV`、`AIRWALLEX_ACCOUNT_ID`、`AIRWALLEX_CLIENT_ID`、`AIRWALLEX_API_KEY` 和 `AIRWALLEX_WEBHOOK_SECRET`。确认密钥有 `Payments > Payment Acceptance > Read` 权限。`demo` 显示为测试，`prod` 显示为正式。只比对 `provider='airwallex'` 且 `payment_ledger.channel_scope` 匹配当前环境和商户的订单。
3. 在服务端设置 `AIRWALLEX_SETTLEMENT_CURRENCIES`。按商户实际配置列全[主要结算币种和备用结算币种](https://www.airwallex.com/docs/payments/about-airwallex-payments/settle-into-your-airwallex-balance.md)，用逗号分隔大写三字母代码，例如 `HKD,USD`。订单使用 CNY，结算可能换汇。漏填币种会漏查对应批次，接口无法自动发现遗漏。空值和重复项会阻止新建对账。
4. 打开后台「渠道对账」，确认结算币种和按钮上的环境。选择已结束的北京日期，默认昨天。点「核对空中云汇正式账单」或对应测试按钮。每次重跑都新建一批，保留旧记录。

## 日期和金额

每天从北京时间 00:00 起，到次日 00:00 前结束。2024-02-29 对应 UTC 2024-02-28 16:00 至 2024-02-29 16:00，不含终点。渠道按 `settled_at` 归日，明细同时显示流水创建时间和结算时间。本站支付按 `orders.paid_at` 归日，已退款订单按确认退款时写入的 `orders.updated_at` 归日。支付和退款分开核对。

结算可能晚于支付或退款。商户时区、节假日、结算周期和保证金都会影响入账时间。当天本地确认而尚未结算的交易会显示差异。结算日也会标出本地确认跨日。先查结算计划，等实际结算后核实两天的记录。未结算交易的状态另按[定期核对](payments.md#定期核对)检查。钱包转账、提现和银行到账另查。

[渠道读取](../src/packages/reconciliation/lib/channel.ts)使用[支付客户端](../src/packages/airwallex/lib/client.ts)和以下两个 GET 接口。

| 步骤 | 请求与校验 |
| --- | --- |
| [查询结算批次](https://www.airwallex.com/docs/api/finance/settlements/list.md?version=2026-08-21) | `/api/v1/pa/financial/settlements` 按 `currency` 分别查询 `status=SETTLED`。`from_settled_at` 和 `to_settled_at` 均含端点，终点传次日零点前 1 毫秒。`page_num` 从 0 开始，每页最多 100 批。 |
| [读取批次明细](https://www.airwallex.com/docs/api/payments/settlement_records/list.md?version=2026-08-21) | `/api/v1/pa/settlement_records` 按 `settlement_id` 查询，每页最多 50 笔。`has_more` 为真时，将 `page_after` 原值作为下一页的 `page`。逐笔核实商户、批次、币种和结算时间。去重后净额之和必须等于该批次的 `amount`。 |

每次核对合计最多读取 50 页，包含两个接口和所有币种。请求失败、分页不完整、重复批次、冲突流水、明细为空、范围错误、毛额、手续费、税费或净额缺失、金额精度错误、批次金额不符时整批显示读取失败，不产生部分汇总。先对照[官方结算报表](https://www.airwallex.com/docs/payments/payment-operations/reporting/settlement-report.md)核实权限、范围、字段和批次数量。超过上限时请用官方报表人工核对。数据库写入失败时先查对账记录，确认批次是否存在。

[明细比对](../src/packages/reconciliation/lib/compare.ts)将 `Payment` 和 `Refund` 分开。用 `order_id` 匹配 32 位十六进制订单号，用 `payment_intent_id` 匹配支付编号。支付的 `source_id` 指向支付尝试，退款的 `source_id` 匹配 `refund_id`。检查原交易币种、正数 `transaction_amount`、订单全价和本地确认状态。争议、保证金变动、冲正和其他类型单列，交人工核实。

接口金额按各币种的主单位读取。后台按最小货币单位分币种显示，人民币以分计，日元以日元计。`gross_amount` 支付为正，退款为负。渠道扣费和相关税费通常为负。页面将 `fees` 与 `taxes_on_fees` 分别取反显示，正数表示扣除，负数表示退回。逐笔检查毛额减手续费、再减相关税费是否等于 `net_amount`。例如毛额 9.90 元、手续费字段 −0.39 元、税费字段 −0.01 元，页面显示 990、39、1 和净额 950 分。未知费用不会当作零。创作者分成另按[原协议](earnings.md)核对。

## 处理差异

1. 打开批次，点「待处理」。按结算批次和流水号在空中云汇查来源、原币金额、手续费、税费和净额。相同流水号只计一次并提示。不同流水号指向同一订单时保留各笔，检查重复扣款或部分退款。换汇时同时核对原币与结算币金额。
2. 点「查订单」打开 `/admin/orders`。渠道有记录而本地缺失时，先查商户、环境、原订单和通知。同一商户下其他系统的交易也会出现。仅本地有记录时查结算日期和币种配置。按[异常处理](payments.md#异常处理)处置，避免重复退款。
3. 查清原因后展开「记录处理结果」，输入依据和结论，点「保存并关闭差异」。不要填个人信息或密钥。同一项只能关闭一次，关闭仅影响本批待处理数量。
4. 从「对账记录」打开原批次，查渠道、操作人、核对时间、页数、原始差异和处理记录。[存储逻辑](../src/packages/reconciliation/report.ts)只保存核对所需字段，不保存完整响应。查看旧 Stripe 批次不会请求旧渠道。重新发起核对只查空中云汇。

## 本地验证

运行 `pnpm run test:int tests/int/reconciliation.int.spec.ts`。[专属测试](../tests/int/reconciliation.int.spec.ts)使用内存 SQLite 和模拟网络响应，检查两层分页、商户隔离、跨日、币种、费用、退款、失败回滚、人工复核和历史标签。真实商户权限、实际结算和银行到账仍需授权后另行验证。
