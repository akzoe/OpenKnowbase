# 深模块约定

每个一级目录对应一个业务包。根文件是调用入口，按用途命名。实现放在 `lib/` 等子目录。不要用一个 `index.ts` 转出全部内部函数。让调用者传业务参数，把权限复核、存储语句、并发条件和失败处理留在包内。

例如应用可从 `@/packages/example` 导入 `orderedIds`。它负责过滤、去重和排序。包内的[测试](example/tests/example.test.ts)只断言结果与输入不变，不依赖[去重实现](example/lib/impl.ts)。新增同类测试放在 `tests/*.test.ts`，由 `pnpm test:int` 发现。

```ts
import { orderedIds } from '@/packages/example'

orderedIds([10, 2, 10]) // [2, 10]
```

## 依赖检查

`pnpm typecheck` 先运行 `pnpm lint:boundaries`，再生成路由类型并执行 TypeScript。规则在[根配置](../../.dependency-cruiser.cjs)，纳入类型依赖和可解析的动态导入。

- `entrypoint-boundary-from-app` 要求页面、脚本和外部测试从包根文件导入。
- `entrypoint-boundary-across-packages` 禁止一个包使用其他包的私有实现。
- `tests-through-entrypoints` 要求包内测试通过公开入口验证行为，允许引用同包测试夹具。
- `tests-folder-is-private` 禁止生产代码依赖测试目录。
- `no-circular` 拒绝循环，包括仅类型依赖造成的循环。
- `packages-independent-of-routes` 禁止包反向依赖 Next 应用页面、路由和动作。
- `app-through-domain` 要求应用和 HTTP 路由通过领域入口访问存储。

静态规则不会检查任意字符串、外部 HTTP 调用或 SQL 的业务含义。新增入口时仍须核对权限边界、返回字段和事务结果。参见[实施记录](../../docs/deep-modules.md)。
