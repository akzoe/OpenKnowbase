# 订阅流程用墨黑色主按钮，青柠色只标记当前步骤

编写基线为 `d13596b745986d7d16ac756b43e89bff0a375eee` 加当前工作区未提交的 UI 改动。执行前核对 `git status --short --branch`，保留已有修改。以下路径均从仓库根目录起算。

## 证据链

- **界面**　读者进入确认订单、支付和支付成功页。三个页面都使用 `src/app/(frontend)/payment/flow.tsx:19–39` 的 `OrderFrame`。
- **约定**　`src/app/(frontend)/payment/payment.module.css:1–2,60–65` 指定当前步骤使用青柠色，主操作使用墨黑色。`OrderFrame` 通过 `aria-current="step"` 标记当前步骤。
- **实际表现**　`src/app/(frontend)/layout.tsx:10` 加载 `styles.css`。其中第 1、86–109 行引入 `src/app/clay.css` 并定义按钮。`.btn` 是墨黑底白字，`.btn.primary` 将背景换为与当前步骤相同的 `--accent`。注册、提交订单、支付、开始阅读都用了后者。
- **责任位置**　各页面选择按钮样式。`src/app/(frontend)/payment/SubmitOrder.tsx:6–15` 默认只输出 `btn`，传入 `primary` 才叠加青柠色。`src/app/(frontend)/support/page.tsx:83` 也会传入该属性。
- **待验证**　以上由当前源码确认。实施后需在隔离预览中核对最终颜色、按钮状态和窄屏长文案。

## 设计决定

只在订单页选择现有的墨黑色主按钮。保留进度条青柠色、浅蓝色商品区和次要操作的描边。无进度条的订单查询失败页同样使用墨黑色主操作。

## 复用

沿用 `src/app/clay.css:17,22` 的 `--ink` 和 `--accent`，以及 `.btn`、`.btn.secondary`、`SubmitOrder` 的默认变体。参照 `src/app/(frontend)/payment/qr/page.tsx:34–38` 已取消订单中的“返回知识库”和“查询订单”。无需新组件、颜色或覆盖样式。

## 修改步骤

以下文件位于 `src/app/(frontend)/`。

| 文件 | 修改 | 保留与核对 |
| --- | --- | --- |
| `checkout/[knowledgeBaseId]/page.tsx:55–65,91,151` | 将“注册”链接改为 `className="btn"`。移除提交订单的 `SubmitOrder` 上的 `primary`。 | 访客注册与登录仍携带原返回地址。已登录和模拟下单时，步骤 01 为青柠色，提交按钮为墨黑色。 |
| `payment/qr/page.tsx:75,100–109` | 移除支付按钮的 `primary`。 | 步骤 02 为青柠色。保留渠道、金额和提交状态。复查“重新查询”和“取消订单”仍为次要操作。付款结果不明时仍隐藏支付按钮。 |
| `payment/success/page.tsx:38,51–55` | 将“开始阅读”链接改为 `className="btn"`。 | 步骤 03 为青柠色。仍跳回原笔记或知识库，保留“我的知识库”和“设置密码”分支。 |
| `payment/flow.tsx:57–68` | 在 `Unavailable` 中将“重新查询”和“登录”链接改为 `className="btn"`。 | 保留 `step={0}`，不显示进度条。没有重试或登录入口时，“查询订单”仍为主操作。 |

## 范围

- **直接影响**　以上三个路由及其共用的订单查询失败状态。
- **回归核对**　已退款、已取消、暂时无法订阅和售后提交。售后“提交申请”“提交举报”应保持现有青柠色。
- **排除**　全局按钮规则、`SubmitOrder` 的属性和默认值、站点导航、知识库订阅入口、确认弹窗、价格、支付请求及阅读授权。

## 验收

1. 在 `tests/int/payment-pages.int.spec.ts` 沿用已有页面渲染和 Airwallex 替身。按操作文字核对注册、提交、支付、阅读和查询失败分支的按钮类。保留原有返回地址和禁止重复付款的断言。
2. 在 `tests/e2e/commerce.e2e.spec.ts` 的 `submitOrder`、`payAndRead` 中，分别在点击前核对当前步骤和主操作的计算背景色。指针移开按钮，核对默认状态。颜色取自当前页面的 `--accent` 和 `--ink`。断言限定在订单主内容区。用模拟付款完成购买并读到原会员笔记。
3. 在 320、375、1280 像素宽度检查按钮文字、金额和进度条。窄屏允许长文案换行，不能出现横向溢出。提交中仍禁用按钮并显示“处理中…”。确认没有新增 CSS 规则或改变共用组件。
4. 在仓库根目录运行 `pnpm run test:int tests/int/payment-pages.int.spec.ts`。再按 `docs/verification.md` 的隔离验证流程运行 `bash scripts/wf-ubuntu.sh ci`。两项均应退出 0，浏览器流程应包含新增断言。只用可丢弃数据和模拟渠道。

## 停止条件

若订单模块已更换颜色约定、默认按钮已不再使用墨黑色，或必须改变共用按钮才能实现，先复核当前设计归属。若对应调用点已修复，只补缺失的验证。

## 设计文档

验收后无需新增设计规则。现有 `payment/payment.module.css` 已注明颜色分工。
