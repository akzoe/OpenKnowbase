---
name: "OpenKnowbase 试运营验收"
overview: "按试运营验收清单逐项补证据。未执行项保持未验证。"
todos:
  - id: "p0-preview-drills"
    content: "P0 演练：生产前预览、备份恢复、中断重试、回退"
    status: "pending"
  - id: "p1-real-channels"
    content: "P1 真机和真实商户：真实邮件、第三方登录、真实收退款、对账"
    status: "pending"
  - id: "vault-backup"
    content: "独立云端备份账号和 format 3 准入回执"
    status: "pending"
isProject: true
---

# Plan

验收标准以[邀请制试运营验收](docs/pilot-acceptance.md)为准。每项完成时记录环境、版本、时间、脱敏编号、预期、实际、证据位置和复查结果。

完成条件：

- `p0-preview-drills`：四项演练逐项达到通过条件，记录实际耗时和数据丢失范围。
- `p1-real-channels`：每个真实操作先取授权。商户与平台两侧核对一致，未入账项保留为待核对。
- `vault-backup`：独立账号的备份桶完成对象和控制文件校验，回执通过 format 3 准入。
