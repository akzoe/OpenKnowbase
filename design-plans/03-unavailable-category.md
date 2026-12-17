# 分类不可用时提示清除筛选

Written against: `9ab70b04ef1be8135d05bfdc7595d406b702db1e` 加 2026-12-17 本地未提交变更。已在本地实施并[验证](../docs/verification.md#2026-12-17-前台入口与筛选)。

## Evidence chain

- **页面**　用户从旧分类链接进入首页，例如测试数据中的 `/?category=urban`，没有输入关键词。
- **问题**　`src/app/(frontend)/page.tsx:42-59` 在存在筛选且 `selectedCategory` 为空时一律建议缩短关键词。搜索框可能本来就是空的。该页第 27 行还会保留分类参数，改变关键词无法消除这个筛选条件。
- **依据**　`docs/subsystems.md` 的「发现与阅读」规定停用分类返回空列表。`src/app/(frontend)/_discovery/catalog.ts:150-185` 排除停用分类，非空分类无法匹配时，即使有符合关键词的知识库也返回空列表。
- **归属与影响**　首页 `Feed` 的筛选无结果说明。既有 `tests/int/discovery.int.spec.ts:210-222` 证明停用分类的名称和短链接都返回空列表，未核对页面提示。
- **证据边界**　分类可能已停用、不存在或暂时没有在售内容。返回值不能区分原因，文案不宣称分类已被删除。

## Design decision

在有筛选且没有结果时，先区分是否传入了无法解析的分类。只要 `category` 非空且 `selectedCategory` 为空，无论是否同时输入关键词，都显示「当前分类不可用，清除筛选后可浏览全部知识库。」

## Reuse

- 沿用 `optionsFor` 规范化后的 `category`、`discover` 返回的 `selectedCategory` 和现有 `filtered` 判断。无需二次查询。
- 范例为 `src/app/(frontend)/page.tsx:56-59` 的有效分类说明。保留 `src/app/(frontend)/_discovery/discovery.module.css:83-95` 的 `styles.empty` 和现有 `btn secondary` 清除链接。

## Changes

1. 在 `tests/int/discovery.int.spec.ts` 复用停用分类数据和分页测试的 `prerenderToNodeStream`，渲染真实首页。检查提示段落和清除链接，确认旧实现会在无关键词的失效分类用例中失败。各例独立准备分类数据，避免依赖执行顺序。
2. 在 `src/app/(frontend)/page.tsx` 的 `Feed` 中只改筛选无结果的说明段落。已匹配分类保留带名称的原文，传入但未匹配的分类使用新文案，仅有关键词时保留原建议。保留标题和「清除搜索和筛选」的 `href="/"`、`scroll={false}`、`prefetch={false}`。
3. 在 `tests/e2e/frontend.e2e.spec.ts` 增加独立用例，用样例库中不存在的分类打开首页。检查搜索框为空、提示正确，点击清除后地址不含筛选参数且样例卡片重新出现。无需在真实环境停用分类。

## Scope

- **生效**　首页通过分类名称或短链接进入的无匹配状态，包括同时携带关键词的链接。
- **复查**　有效分类加无匹配关键词、仅关键词无匹配、无筛选空库和查询失败。
- **排除**　分类可见性、目录接口、搜索参数、排序、计数、埋点及创作者入口。保留同文件其他改动。

## Validation

| 输入或状态 | 预期 |
| --- | --- |
| 停用的「城市人文」、`urban`、未知分类 | 显示分类不可用提示，不出现「更短的关键词」 |
| `category=urban&q=简介` | 同样提示清除分类筛选 |
| 有效分类 `art` 加无匹配关键词 | 保留原文“当前分类为「DESIGN」。清除筛选后可浏览全部知识库。” |
| 只有无匹配关键词 | 保留「试试更短的关键词，或查看全部知识库。」 |
| 无筛选空库或加载失败 | 分别保留「还没有公开知识库」或重新加载入口 |

- 在 320 和 1280 像素宽度确认文字完整、清除按钮可见，清除后恢复目录。核对没有新增样式或改变 `discover` 的过滤结果。
- 在仓库根目录先跑基线，实施后重跑 `pnpm run test:int tests/int/discovery.int.spec.ts tests/int/maintenance.int.spec.ts` 和 `pnpm exec tsc --noEmit --incremental false`，预期通过。
- 按 `README.md` 的「本地运行」启动独立样例库，设置与站点同源的 `PLAYWRIGHT_BASE_URL`，在本地模拟环境运行 `pnpm run test:e2e tests/e2e/frontend.e2e.spec.ts`。预期清除筛选和原有搜索、排序、分页流程均通过。

## Stop conditions

若目录接口已将无法识别的分类自动回退到全部，或 `selectedCategory` 为空也可返回该分类的匹配结果，先复核数据约定，不在本次调整查询行为。

## Design documentation

验收后在 `docs/subsystems.md` 的「发现与阅读」记录分类不可用与仅关键词无匹配的提示差异。按 `docs/verification.md` 的「复盘与更新」查重并关联回归用例。将 `tests/int/discovery.int.spec.ts` 纳入快速检查，已有时不重复添加。
