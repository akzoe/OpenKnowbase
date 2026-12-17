# 让知识库详情页的阅读按钮说明实际去向

Written against: `9ab70b04ef1be8135d05bfdc7595d406b702db1e` 加 2026-12-17 本地未提交变更。已在本地实施并[验证](../docs/verification.md#2026-12-17-前台入口与筛选)。

## Evidence chain

- **页面**　有效订阅读者打开 `/kb-profile/[id]`，查看「订阅有效」面板。
- **问题**　从「我的知识库」点击「开始阅读」进入详情页，还没打开笔记，按钮就变成了「继续阅读」。
- **依据**　`src/app/(frontend)/account/library/page.tsx:78-88` 在没有最近笔记时链接到详情页，有最近笔记时「查看目录」会带上该笔记的 `returnTo`。阅读记录的来源见 `src/lib/account-library.ts:40-43`。
- **归属与影响**　`src/app/(frontend)/kb-profile/[id]/page.tsx:80-88,111-116` 的 `ProductPage` 先选指定笔记，再回退到首篇会员笔记或目录首篇。三种情况目前都写「继续阅读」。
- **证据边界**　指定笔记不证明曾经读过。直接打开详情页也可能已有历史记录。本次只说明按钮将按指定目标续读，还是按默认顺序开始。

## Design decision

只在有效授权且存在 `firstNote` 时展示阅读按钮。已有的 `requested` 匹配本库目录条目时写「继续阅读」，否则写「开始阅读」。即使两条路径碰巧指向同一篇，也按是否有明确目标区分。

## Reuse

- 沿用 `src/lib/identity.ts:42-48` 的 `safeReturnTo` 和当前目录匹配逻辑。沿用 `cn('btn primary', styles.cta)`、`prefetch={false}` 和 `profile.module.css` 的购买面板布局。
- 文案范例见 `src/app/(frontend)/account/library/page.tsx:82`。无需新增组件、读取历史或引入新的查询参数。

## Changes

1. 在 `tests/int/access.int.spec.ts` 复用内存库与 `reader`、`viewer`、`find`。按 `tests/int/payment-pages.int.spec.ts` 的 `renderToStaticMarkup` 方式渲染真实 `ProductPage`，传入异步参数。为本组补全知识库简介、分类和目录条目的阅读范围。只断言 `#purchase` 内同一链接的文字和地址，避免目录链接让测试误通过。
2. 在 `src/app/(frontend)/kb-profile/[id]/page.tsx` 的 `grant` 分支仅替换按钮文字为 `requested ? '继续阅读' : '开始阅读'`。保持 `firstNote.id` 生成的地址和空目录条件。不要直接判断原始 `query.returnTo` 是否存在。

## Scope

- **生效**　登录授权和访客授权共用的详情面板。
- **复查**　从「我的知识库」进入、从首页直接进入、通过指定笔记返回目录。
- **排除**　作者管理、未订阅购买、付款成功页、笔记排序、授权校验和进度写入。

## Validation

使用测试库 2，目录依次为公开笔记 10、会员笔记 11 和 12。先在原工作区跑基线，再确认旧实现无法通过下列新增反例。

| 输入或状态 | 面板预期 |
| --- | --- |
| 无参数、外站地址或非本库的笔记 999 | 开始阅读 → `/kb-note/11` |
| 指定本库笔记 12，含查询串或锚点 | 继续阅读 → `/kb-note/12` |
| 指定本库公开笔记 10 | 继续阅读 → `/kb-note/10` |
| 只有公开笔记 10，无参数 | 开始阅读 → `/kb-note/10` |
| 目录为空 | 保留等待发布提示，无阅读按钮 |

- 在已初始化的隔离预览中检查 320 和 1280 像素宽度，确认移动端和桌面端的按钮均指向表中笔记。作者仍见「管理销售」，未订阅读者仍见原购买入口。
- 从仓库根目录运行 `pnpm run test:int tests/int/access.int.spec.ts tests/int/maintenance.int.spec.ts` 和 `pnpm exec tsc --noEmit --incremental false`。预期通过。复查差异，确认没有新增数据库读取、样式或授权分支。

## Stop conditions

若详情页已直接使用最近阅读记录，或指定目标不再经过本库目录校验，先重新核对按钮语义。若要求验证真实阅读历史，另行评估数据范围。

## Design documentation

验收后在 `docs/subsystems.md` 的「发现与阅读」记录指定笔记和默认入口的文案规则。按 `docs/verification.md` 的「复盘与更新」查重，关联真实页面回归用例及验证结果。`access.int.spec.ts` 已在快速检查内。
