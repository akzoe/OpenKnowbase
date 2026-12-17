# 发现页达到展示上限时，准确区分已显示数量和总数

编写基线为 `d13596b745986d7d16ac756b43e89bff0a375eee` 加当前工作区未提交的 UI 改动。执行前核对 `git status --short --branch`，保留已有修改。以下路径均从仓库根目录起算。

## 证据链

- **界面**　首页 `/`、关键词搜索、分类筛选均由 `src/app/(frontend)/page.tsx` 的 `Feed` 显示结果数量和“加载更多知识库”。
- **约定**　`docs/subsystems.md:17` 规定每页累计增加 6 个结果，最多 50 页。页面已有两种说法。“已显示”表示当前展示量，“共”表示全部匹配量。
- **计算路径**　`src/lib/catalog.ts:14–31` 的 `listBases` 取出符合条件的知识库。`src/app/(frontend)/_discovery/catalog.ts:15–22,165–181` 的 `optionsFor` 限制页码，`discover` 筛选、排序并截取前 `page * 6` 个结果。第 50 页时 `hasMore` 一定为假。
- **问题**　`src/app/(frontend)/page.tsx:34–47,74–77,101–106` 把 `hasMore` 同时用于计数前缀和加载入口。有 301 个有效匹配时，第 50 页展示 300 张卡片，标题却写“共 300 个”。隐藏加载入口符合分页上限，计数文案有误。
- **待验证**　这是源码可推导的边界情况。未核实线上目录是否已达到该规模。用隔离数据复现。

## 设计决定

将“仍有匹配结果未展示”和“允许继续加载”分开判断。前者决定计数前缀，后者只决定分页入口。保留当前展示量、每页数量和页码上限。

## 复用

沿用 `discover` 中的 `matches`、`limit`、`knowledgeBases` 和 `hasMore`。沿用 `Feed` 在普通分页中使用的“已显示 N 个”和最后一页使用的“共 N 个”，保留 `styles.count` 和 `aria-live="polite"`。无需新组件、额外查询或新增公开接口字段。

## 修改步骤

1. **`src/app/(frontend)/_discovery/catalog.ts`**
   在 `discover` 内用 `const hasUndisplayedMatches = matches.length > limit` 表示还有匹配项被页长截断。将该布尔值加入内部返回对象。保持 `hasMore: page < 50 && hasUndisplayedMatches`。比较筛选后的数量，保留排序、切片和 `cardsFor` 的调用方式。恰好 300 个与 301 个时，两个分支必须能区分。
2. **`src/app/(frontend)/page.tsx`**
   在 `Feed` 解构新字段。将计数前缀改为 `hasUndisplayedMatches ? '已显示' : '共'`，数字继续使用 `knowledgeBases.length`。保留 `hasMore` 对加载链接的控制。核对第 50 页不会生成第 51 页链接。
3. **`tests/int/discovery.int.spec.ts`**
   沿用 `listBases` 模拟数据和不持久化的 D1。为边界用例准备互不重复的知识库编号，并在临时库补齐对应在售记录和有效作者，保证 `cardsFor` 返回预期数量。用例结束后清理新增记录。验证 `discover(optionsFor(query))` 的两个布尔值和卡片数。再通过现有 `GET` 测试入口验证公开响应字段不变。
4. **`tests/e2e/frontend.e2e.spec.ts`**
   在现有加载更多、筛选和清空结果流程中核对可见文案与 `#explore article` 数量一致。在独立测试数据中验证下表的 300 与 301 条分界，不改变共用种子数量。第 50 页两种情况都不能显示加载链接。

## 范围

- **直接影响**　首页、搜索及分类列表的非空计数。推荐排序和最新更新共用同一判断。
- **回归核对**　`src/app/(frontend)/api/discovery/route.ts:4–9` 只返回 `categories`、`knowledgeBases`、`hasMore`。保持字段和缓存策略。曝光事件的 `resultCount` 继续取实际卡片数。
- **排除**　排序、分类、权限、目录接口契约、空状态和错误提示。不要把上限写死在页面里，也不要开放第 51 页。

## 验收

以下数量均指筛选后的有效匹配项。使用可丢弃数据，表中每个匹配项都能生成卡片。

| 匹配数 | 请求页码 | 应显示 | 加载更多 |
| --- | --- | --- | --- |
| 0 | 1 | 原空状态，无计数 | 无 |
| 7 | 1 | 已显示 6 个 | 有 |
| 7 | 2 | 共 7 个 | 无 |
| 301 | 49 | 已显示 294 个 | 有 |
| 300 | 50 | 共 300 个 | 无 |
| 301 | 50 | 已显示 300 个 | 无 |
| 301 | 51 | 已显示 300 个，页码按 50 处理 | 无 |

- 让 301 条中的一条不匹配关键词，再用分类重复检查。两次都应显示“共 300 个”。在 320、375、1280 像素宽度检查计数、长关键词和排序控件不超出页面。
- 确认旧实现会在 301 条的第 50 页断言失败，新实现通过。核对计数逻辑没有新增数据请求，未更改按钮、卡片或计数样式。
- 在仓库根目录运行 `pnpm run test:int tests/int/discovery.int.spec.ts`。再按 `docs/verification.md` 的隔离验证流程运行 `bash scripts/wf-ubuntu.sh ci`。两项均应退出 0，目录测试应包含上述边界断言。

## 停止条件

若目录已改为服务端分页、`matches` 不再包含全部筛选结果，或新字段会直接进入公开响应，先复核数据来源和接口边界。若已经能正确区分上限与总数，只补缺失的验证。

## 设计文档

验收后无需新增设计规则。沿用 `docs/subsystems.md` 已记录的分页上限。
