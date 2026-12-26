# OpenKnowbase 项目交接

## Large goal

运营邀请制试运营：创作者发布知识库，读者注册、试读、订阅、跨设备续读，退款和分成冲销可核对。

## Success condition

[pilot-acceptance 清单](docs/pilot-acceptance.md)逐项通过并留证据：本地复查全绿；P0 预览、备份恢复、中断重试和回退演练达标；P1 真实邮件、第三方登录、真实收退款和对账在另行授权后逐项核实。未执行的项目写未验证。生产就绪返回 200，六项业务告警保持为零。

## Decisions

- 杠杆：通过验收的有效产出除以人类注意力分钟。值缺失时留空，不估算，不用回复速度代替。2026-12-18 确定。
- 发布路径：Ubuntu 隔离预览后直接发布生产站。旧预生产站退出发布流程。
- 准入：现行 format 2 校验 CI 和 Worker 报告内容。独立云端备份账号未就绪，format 3 回执暂未启用。见[版本准入与回滚](docs/operations.md#版本准入与回滚)。
- 权限来源：机密只放在对应环境的机密管理器。文档、偏好和计划只给指针，不授予权限。

## References

- 验收、证据和经验台账：[快速检查](docs/verification.md#快速检查)、[经验台账](docs/verification.md#经验台账)、[维护记录](docs/verification.md#维护记录)。
- 发布、备份、回滚和告警：[版本准入与回滚](docs/operations.md#版本准入与回滚)、[D1 与 R2 备份](docs/operations.md#d1-与-r2-备份)。
- 上线资源、配置和待核实项：[上线资源清单](docs/launch.md)。
- 现场验收：[邀请制试运营验收](docs/pilot-acceptance.md)。
- 付款和退款操作：[收款与退款操作手册](docs/payments.md)。
- 渠道对账：[对账步骤](docs/reconciliation.md#开始前)。
- 发信配置：[邮件](docs/email.md)。
- 第三方登录配置：[Google 和 Apple 登录](docs/social.md)。
- 创作者分成：[试运营分成](docs/earnings.md)。
- 售后和举报：[售后与举报](docs/support.md)。
- 法律和经营信息：[法律核对清单](docs/legal.md)。
- 接口目录：[全站 HTTP API](docs/api.md)。运行时以 `GET /api/v2` 为准。

## Tracker

- Project link or key: `github.com/akzoe/OpenKnowbase`
- Active task link or key: 当前无进行中任务；最近完成文档收口与守护测试发布，2026-12-19，无外部任务编号。

当前事实：

- 生产已上线 `07c68db`，Worker `7b63453d-1818-49a2-9e8b-991ac6e1aa60` 承接 100% 流量，回滚版本为 `fcce21b5-2ead-4f4b-8699-007ac5b2a767`。见[发布记录](docs/verification.md#2026-12-19-文档收口与守护测试生产发布)。
- 未验证：真实邮件、Google 和 Apple 登录、真实商户收退款和对账、独立云端备份、定时补偿和告警送达。逐项见[上线资源清单](docs/launch.md)和[试运营验收](docs/pilot-acceptance.md)。
- format 3 独立备份回执及测试保存在原开发机的 Git stash，名称为 `OpenKnowbase format 3 vault receipt`。云端备份账号就绪后，在独立工作区恢复并复测，确认对象和控制文件均可回读后再启用。
- 历史发布和维护过程只写在[维护记录](docs/verification.md#维护记录)。本节只记当前事实。

## Local

Local means the user's computer.

- Current branch: `main`。提交以 `git log` 为准。
- Uncommitted changes: 保留。先跑 `git status --porcelain -uall` 核对，再动手。
- Running processes: 无本机常驻服务。复查时核对预览容器和端口状态。
