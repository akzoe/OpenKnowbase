# OpenKnowbase 维护入口

适用于整个仓库。在根目录运行命令。

新增或引用包前先看[深模块约定](src/packages/README.md)。

1. 接手任务先读[当前目标与交接](project-context.md)、[项目偏好](preferences.md)和[经验台账](docs/verification.md#经验台账)，避免重复已知错误。运行 `git status --short --branch`，区分已有修改和本次工作。若同一处有新改动，先核对归属，保留原内容。
2. 初次启动读[本地运行](README.md#本地运行)。按任务选读下方对应章节，从页面或接口追到写入方和读取方。先在原工作区运行相关测试。
   - 改首页、笔记或翻页时看[发现与阅读](docs/subsystems.md#发现与阅读)。
   - 改登录、头像、媒体或注销时看[账户与文件](docs/subsystems.md#账户与文件)和[登录修复记录](docs/verification.md#登录修复)。
   - 改编辑、审核或停售时看[创作与运营](docs/subsystems.md#创作与运营)。改购买、续购或退款时还要看[订单与授权](docs/subsystems.md#订单与授权)。
   - 改脚本写入或评论时看[写入接口](docs/subsystems.md#写入接口)和[会员笔记反例](docs/verification.md#会员笔记反例)。改子站时看[子站发布](docs/subsystems.md#子站发布)。
   - 改路由、数据库、依赖或部署配置时看[路由与存储](docs/subsystems.md#路由与存储)和[扩大检查范围](docs/verification.md#扩大检查范围)。
3. 交付前按[验收与恢复](docs/verification.md)复查最终变更。行为改变时更新对应章节和测试。改路径时检查链接。确认新错误、返工或漏报时，按[复盘与更新](docs/verification.md#复盘与更新)更新经验台账并补守护测试。交付前清理本次在 `tmp/` 创建的文件，确认 `git status --short` 只包含本次授权改动。事实未变时沿用原记录。

本地操作以当前请求为准。涉及外部写入、发布、提交、推送、权限或删除持久数据时先核对授权。目标不清或操作结果未知时，暂停该步并核实已有结果。测试使用可丢弃的数据，日志中去掉凭据和个人信息。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
