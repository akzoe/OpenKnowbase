# OpenKnowbase 项目交接

## Large goal

从现有代码重建 OpenKnowbase 的项目文档和维护流程。

## Success condition

新会话从 [AGENTS.md](AGENTS.md) 找到业务约定、实现、验证命令、反例、经验台账和上次记录，能在本地复查，事实不变时无需改文件。确认的新错误进入经验台账并有守护测试，后续改动触发回归时检查会失败。

## Library

- [本地运行](README.md#本地运行)说明依赖、数据和启动方法。[项目偏好](preferences.md)记录用户明确提出的要求。
- [业务规则和代码位置](docs/subsystems.md)按用户操作连接页面、接口、服务、数据和测试。
- [验收与恢复](docs/verification.md)说明如何选检查、处理失败和保存证据。[经验台账](docs/verification.md#经验台账)列出已确认的错误、守护测试和失效条件，[复盘与更新](docs/verification.md#复盘与更新)说明何时补记。新的维护结论放在该文的维护记录中。旧日志只说明当时的结果。

## Tracker

2026-12-16 的[经验台账与自动守护](docs/verification.md#2026-12-16-经验台账与自动守护)由当前会话负责，范围是经验台账、复盘流程和文档守护测试。上次[文档维护](docs/verification.md#2026-12-16-初始化与目录复查)记录了本地初始化、失败恢复和目录行为，[重建维护入口](docs/verification.md#2026-12-16-重建维护入口)保留了会员笔记回归测试的依据。未提供外部任务编号。

接手示例。要改会员笔记时，从入口进入[写入接口](docs/subsystems.md#写入接口)，查看 `createNote` 和 `readNote`。按[会员笔记反例](docs/verification.md#会员笔记反例)找到测试，再对照上次记录。修改前后都检查回执和存储值。

后续改动按影响范围补证据。退回后修改再送审的浏览器流程、退款中途失败的回滚和两个请求同时发布子站，尚未找到对应的专项测试。现有子站测试覆盖并发编辑，不能直接证明并发发布。

## Local

2026-12-16 接手时，`main` 在 `feab339`，比本地记录的 `origin/main` 多 4 次提交，暂存区为空。下次先用 `git status --short --branch` 核实现场。

- 已有改动包括旧文档和旧集成接口删除、新写入路由和测试、评论迁移、阅读逻辑及测试、登录测试、目录缓存文件和 `docs/reuse-evidence/` 历史日志。本轮新增 `tests/int/maintenance.int.spec.ts`，更新入口文档、`README.md`、`project-context.md` 和 `docs/verification.md`，未改业务代码。这些内容没有全部进入 Git 提交。以当前工作区为准。
- 重建时更新了根目录文档和 `docs/verification.md`，新建 `docs/subsystems.md`，并在已有的 `tests/int/write-api.int.spec.ts` 中追加一项测试。`tmp/` 下还有早先会话留下的 `doc-seed-*` 副本和日志，归属未确认前保留。
- 本次没有启动常驻服务或安排定时任务，没有提交、推送或发布。复查时使用当前工作区，单独检出 `feab339` 会缺少新路由、新测试和维护测试。
