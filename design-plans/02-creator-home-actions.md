# 让已是创作者的用户从首页直接进入工作台

Written against: `9ab70b04ef1be8135d05bfdc7595d406b702db1e` 加 2026-12-17 本地未提交变更。已在本地实施并[验证](../docs/verification.md#2026-12-17-前台入口与筛选)。

## Evidence chain

- **页面**　首页 `/` 的首屏、非空目录下方「把笔记写成知识库」区块和无筛选的空目录。
- **问题**　`src/app/(frontend)/page.tsx:64,125,153` 的三处链接固定邀请申请。创作者能在同页看到自己知识库的「我的创作」标记，却仍收到申请邀请。
- **依据**　`src/app/(frontend)/layout.tsx:41` 将角色交给主导航。`src/app/(frontend)/nav.tsx:84-91` 为创作者选择 `/creator-dashboard`。`src/app/(frontend)/(creator)/creator-onboarding/page.tsx:35-36` 已为同一角色显示「你已是创作者」和「进入工作台」。
- **归属与影响**　首页的 `HomePage` 和 `Feed` 各自输出链接。后两处按目录有无内容互斥，不会同时出现。
- **证据边界**　`src/app/(frontend)/_discovery/cards.tsx:53` 的「我的创作」只表示卡片归属。没有在售作品的创作者也需要工作台入口。

## Design decision

仅当当前用户的 `role === 'creator'` 时，将首页正文中出现的创作者申请入口换为「进入工作台」，地址为 `/creator-dashboard`。其余角色和未登录用户沿用各位置原文和地址。

## Reuse

- 复用 `src/lib/auth.ts:9-15` 经请求缓存的 `viewer()`，以及现有 `Link` 和 `src/app/(frontend)/styles.css:98-118` 的按钮变体。
- 角色判断沿用主导航，文字和目标沿用申请页。无需新增全站组件、客户端鉴权或角色接口。

## Changes

1. 在 `tests/int/discovery.int.spec.ts` 将固定匿名的 `viewer` 模拟改为每例重置、默认返回空值的模拟。复用现有 `prerenderToNodeStream` 渲染 `HomePage`，分别提供创作者、读者、管理员和匿名身份。用 `listBases` 控制有内容和空目录。先证明旧页面对创作者仍显示申请文字。
2. 在 `src/app/(frontend)/page.tsx` 中让 `HomePage` 在服务端读取当前角色，与读取 `searchParams` 并行。把 `isCreator` 布尔值传给 `Feed`。仅在下表三处按角色同时选择文案和地址。保留现有 `Suspense`、搜索和目录加载方式。

| 位置 | 既有样式 | 创作者 | 其他身份，仍去 `/creator-onboarding` |
| --- | --- | --- | --- |
| 首屏 | `btn secondary` | 进入工作台 | 成为创作者 |
| 非空目录的创作介绍 | `btn` | 进入工作台 | 申请成为创作者 |
| 无筛选的空目录 | `btn primary` | 进入工作台 | 申请成为创作者 |

3. 在 `tests/e2e/layout.e2e.spec.ts` 复用创作者登录和 `checkLayout`。检查首页后点击首屏「进入工作台」，确认回到 `/creator-dashboard` 且标题为「创作工作台」。接着执行原有工作台检查。

## Scope

- **生效**　首页 `main` 内三个位置。无匹配的筛选结果和加载失败时只改变首屏入口。
- **复查**　创作者即使不拥有当前结果中的任何卡片也应进入工作台。访客、读者、管理员保持原样。
- **排除**　页脚「创作者申请」、主导航、申请审核、工作台权限、卡片归属以及筛选无结果时的提示。保留同文件其他改动。

## Validation

- 在有结果和无筛选空目录两种场景，创作者正文中各有两个「进入工作台」链接，筛选无结果时只有一个。逐位置核对文字、地址和样式，正文内不得残留申请链接。切换到普通读者后恢复申请入口。
- 在 320、375、1280 像素宽度检查首屏按钮完整可见、页面无横向溢出，三条阅读卖点保持原文。确认没有按卡片归属或查询参数判断角色。
- 从仓库根目录先跑基线，实施后重跑 `pnpm run test:int tests/int/discovery.int.spec.ts tests/int/maintenance.int.spec.ts` 和 `pnpm exec tsc --noEmit --incremental false`，预期通过。
- 按 `README.md` 的「本地运行」启动独立样例库，测试终端设置 `OKB_LOCAL=1`、`OKB_SANDBOX=1`、初始化用的 `OKB_SEED_PASSWORD` 和与站点同源的 `PLAYWRIGHT_BASE_URL`。运行 `pnpm run test:e2e tests/e2e/layout.e2e.spec.ts`，预期角色跳转及原布局检查均通过。

## Stop conditions

若主导航与申请页的创作者目标已不一致，或首页已由其他组件统一生成角色入口，先复核归属。若发现工作台权限异常，单独记录，不在本改动里放宽授权。

## Design documentation

验收后在 `docs/subsystems.md` 的「发现与阅读」记录首页正文的创作者入口规则。按 `docs/verification.md` 的「复盘与更新」查重并关联回归用例。将 `tests/int/discovery.int.spec.ts` 纳入快速检查，已有时不重复添加。
