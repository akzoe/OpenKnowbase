# Cloudflare 发布与恢复

## 本机演练

先装依赖，在仓库根目录执行两条命令。它们只用本机临时配置，不连接云端。完成标准：演练脚本输出 `ok`，三组测试退出 0，临时目录已清除。

```sh
node scripts/ops-recovery.mjs drill
pnpm run test:int tests/int/operations.int.spec.ts tests/int/monitoring.int.spec.ts tests/int/maintenance.int.spec.ts
```

[演练脚本](../scripts/ops-recovery.mjs)在 `tmp/` 下用临时配置运行，关闭远程绑定和持久化。[演练断言](../tests/int/operations.int.spec.ts)检查 D1、R2 恢复和退款隔离。边界：演练用小表和简化的退款触发器；[业务告警测试](../tests/int/operations.int.spec.ts)另用[真实迁移](../src/migrations/index.ts)建内存库。两者都证明不了云端备份可用。

## 生产前预览

发布只走两个地方：Ubuntu 隔离预览和生产站。旧预生产站退出发布流程，不再部署、验收或读取数据；旧资源保留，清理另行授权。

1. 按[扩大检查范围](verification.md#扩大检查范围)在 Ubuntu 运行 `ci` 和 `worker`。两者都用临时数据。
2. 需要人工看时，用项目 Ubuntu 预览和隧道打开隔离预览。
3. 保持生产库只承接真实流程数据，预览里不向生产库写样例、不开模拟支付。

完成标准：`ci` 和 `worker` 退出 0，证据对应同一快照。预览结果只证明本地流程；真实邮件、OAuth、支付和签名回调按[现场验收](pilot-acceptance.md)在真实环境另行核实。

## 就绪与业务告警

试运营用[现有定时器和心跳告警](launch.md#定时补偿和告警)定时运行本节两项检查。两项独立运行，各自保存退出码；这里不创建定时任务，也不发送通知。

1. 在目标环境的副本运行，并设 `SITE` 为该环境 HTTPS 来源，不带结尾斜线。命令用只读权限访问远端。
2. 保存每项退出码：0 表示通过，1 表示告警，2 表示检查本身失败。管道任一步出错都通知值班人。

```bash
set -euo pipefail
node scripts/ops-release.mjs ready "${SITE:?}"
sql=$(node scripts/ops-release.mjs sql)
pnpm exec wrangler d1 execute D1 --remote --config wrangler.jsonc --command "$sql" --json |
  node scripts/ops-release.mjs business
```

[检查脚本](../scripts/ops-release.mjs)负责判定。[就绪测试](../tests/int/operations.int.spec.ts)和[告警测试](../tests/int/monitoring.int.spec.ts)覆盖异常响应、单项告警和计数缺失。就绪查询不读 R2。建议每分钟查就绪、每五分钟查业务，先评估 D1 扫描成本。首次上线新表前，先在隔离的迁移副本查业务，生产迁移后再查。

下表按信号处置。任一信号非零先停下对应动作，再查根因：

| 信号 | 处理 |
| --- | --- |
| 就绪失败或 `grant_mismatch` 大于 0 | 立即暂停发布。检查迁移、订单、买家、知识库和撤权。确认风险后由值班人按授权暂停受影响的购买或阅读入口。 |
| `revenue_mismatch` 大于 0 | 暂停对应结算。检查 Airwallex 和历史 Stripe 订单快照和收退款两侧分成记录。历史订单先核对[原协议](earnings.md)。 |
| `payment_issue` 或 `overdue` 大于 0 | 查 `/admin/orders` 和原渠道记录。后者表示结账超过 30 分钟仍缺会话号或补偿计划，或批准退款超过 30 分钟仍在处理。不要重复付款或退款。 |
| `stalled_retry` 大于 0 | 补偿逾期超过 10 分钟。待付款项同时进入后台核对队列。核对调度器和 `/api/internal/payments/reconcile` 的执行结果。该 POST 会写数据，不作健康探针。 |
| `unreviewed` 大于 0 | 到 `/admin/reconciliation` 核对未复核的差异。每天另按[对账步骤](reconciliation.md#开始前)确认目标环境和结算日有成功批次。没有批次或读取失败都记为未核对，即使差异数为零。 |
| Worker 日志出现 `payment.storage_unavailable`、`payment.notification_failed`、`payment.reconciliation_unavailable` | 立即核对存储、签名通知或补偿执行情况。按 `transaction.failed` 的操作类型观察失败数量。检查 Worker 异常、5xx、D1 错误和 R2 失败率。 |

日志只留环境、版本、时间、操作和汇总数。请求正文、邮箱、手机号、验证码、登录凭据和支付回执全文不进日志。生产采集、告警接收人和断流报警另行确认，并做一次获准的告警送达测试。

## D1 与 R2 备份

目标：最多丢失 24 小时数据，两小时内恢复服务，先用实际容量演练确认。建议每日和迁移前各做一次完整备份。保留期由数据负责人按隐私和注销政策确认；保留多代加密副本，限制读写，定期演练恢复和到期清除。D1 Time Travel 的保留窗口取决于账号计划。

备份步骤：

1. 在目标副本核对 Worker 版本、D1 UUID 和 R2 桶。
2. 获准后暂停全部写入：后台、脚本、回调、补偿和媒体上传。记录 UTC 起点、待补事件和关键表行数。无法暂停时记录跨存储不一致风险，两份副本不算同一时点。
3. 备好独立备份账号的上锁目标桶和支持 S3 元数据的 rclone：源端只读，目标端只写新备份并可回读。`SOURCE` 为 `remote:源桶`，`VAULT` 为另一账号的 `remote:备份桶`，`SNAPSHOT` 为受保护磁盘上尚不存在的绝对目录，不存入项目。
4. 运行命令并保存输出。

```bash
set -euo pipefail
umask 077
mkdir "${SNAPSHOT:?}"
run=$(node -p 'require("node:crypto").randomUUID()')
copy="${VAULT:?}/$run/objects"
printf '%s\n' "$run" > "$SNAPSHOT/id"
pnpm exec wrangler d1 time-travel info D1 --json > "$SNAPSHOT/bookmark.json"
pnpm exec wrangler d1 export D1 --remote --output "$SNAPSHOT/d1.sql"
rclone lsjson "${SOURCE:?}" --recursive --files-only --metadata > "$SNAPSHOT/source.json"
rclone copy "$SOURCE" "$copy" --metadata --immutable
rclone check "$SOURCE" "$copy" --download
rclone hashsum sha256 "$SOURCE" --download | LC_ALL=C sort > "$SNAPSHOT/objects.sha256"
rclone lsjson "$copy" --recursive --files-only --metadata > "$SNAPSHOT/copy.json"
node scripts/ops-recovery.mjs manifest "$SNAPSHOT/d1.sql" "$SNAPSHOT/source.json" \
  "$SNAPSHOT/copy.json" > "$SNAPSHOT/backupManifest"
rclone copy "$SNAPSHOT" "$VAULT/$run/control" --immutable
rclone check "$SNAPSHOT" "$VAULT/$run/control" --download
```

完成标准：`rclone check --download` 对象字节一致；`manifest` 核对路径、大小、MIME 类型和元数据（忽略复制时间字段），并记录清单与 SQL 的 SHA-256。把 `backupManifest` 和 `objects.sha256` 的摘要、备份编号和命令结果存到独立受保护位置，核实对象数量。意外空桶或导出缺表时停止。确认完整后恢复写入，记录 UTC 结束时间。中断后保留不完整副本，另起新编号。`--immutable` 只防覆盖，替代不了存储端保留锁。

### 恢复到空资源

1. 核对备份编号。从 `control` 下载到新的受保护目录 `RESTORED`。
2. 独立保存可信摘要：备份时在 `SNAPSHOT` 目录内运行 `shasum -a 256 backupManifest objects.sha256`，结果指向 `TRUSTED_CHECKSUMS`，用绝对路径。
3. 获准后备隔离的新空 D1 和新空桶：`RECOVERY_CONFIG` 只绑定新库，`TARGET` 为新桶。由第二人核对账号、UUID、桶、空表、空对象和权限。凭据只写新资源，恢复环境不开放公网、不外发消息。

```bash
set -euo pipefail
copy="${VAULT:?}/${run:?}/objects"
rclone copy "$VAULT/$run/control" "${RESTORED:?}" --immutable
rclone check "$VAULT/$run/control" "$RESTORED" --download
(cd "$RESTORED" && shasum -a 256 -c "${TRUSTED_CHECKSUMS:?}")
rclone hashsum sha256 "$copy" --download | LC_ALL=C sort > "$RESTORED/downloaded.sha256"
cmp "$RESTORED/objects.sha256" "$RESTORED/downloaded.sha256"
node scripts/ops-recovery.mjs manifest "$RESTORED/d1.sql" "$RESTORED/source.json" \
  "$RESTORED/copy.json" > "$RESTORED/verified"
cmp "$RESTORED/backupManifest" "$RESTORED/verified"
pnpm exec wrangler d1 execute D1 --config "${RECOVERY_CONFIG:?}" --remote --file "$RESTORED/d1.sql"
pnpm exec wrangler d1 execute D1 --config "$RECOVERY_CONFIG" --remote --command 'PRAGMA foreign_key_check'
rclone copy "$copy" "${TARGET:?}" --metadata --immutable
rclone check "$copy" "$TARGET" --download
rclone lsjson "$TARGET" --recursive --files-only --metadata > "$RESTORED/target.json"
node scripts/ops-recovery.mjs manifest "$RESTORED/d1.sql" "$RESTORED/source.json" \
  "$RESTORED/target.json" > "$RESTORED/recovered"
cmp "$RESTORED/backupManifest" "$RESTORED/recovered"
```

完成标准：外键检查返回零行；迁移表、触发器、订单、授权、退款、审计、补偿队列和媒体数量与备份一致；隔离 Worker 就绪和业务告警正常，头像与媒体可读回。切换前先对账并补齐备份后的支付、撤权及注销变更。记录恢复耗时、实际丢失窗口和差异。失败时保留现场，不把 SQL 重放到半成品库。原库 Time Travel 会覆盖后续写入，须另行获准并先保存当前库及书签；它不回退 R2、商户或邮件服务。

## 版本准入与回滚

只在干净的生产候选提交上执行，一次发一个版本，禁止并行发布。用独立受保护的 EVIDENCE 目录保存同一候选的 Ubuntu 验收结果、备份和恢复演练。动手前刷新生产状态，核对来源、绑定和版本。

1. 生成复核文件：恢复演练输出、当前生产版本、证据摘要。

```bash
set -euo pipefail
umask 077
node scripts/ops-recovery.mjs drill > "$EVIDENCE/restoreDrill"
pnpm exec wrangler deployments status --config wrangler.jsonc --json | node -e 'const {versions}=JSON.parse(require("node:fs").readFileSync(0)); console.log(JSON.stringify({versions}))' > "$EVIDENCE/prod.json"
(cd "$EVIDENCE" && shasum -a 256 ci worker previewSmoke backupManifest restoreDrill)
```

2. 按[准入校验](../scripts/release-evidence.mjs)和[正反例](../tests/int/operations.int.spec.ts)填写 format 2 发布记录，包含实际复核时间、正式来源、回退版本、兼容性和告警结论、批准记录与五份证据摘要。独立备份回执另存，未执行的检查不填通过。
   - `ci` 和 `worker` 均保存为 JSON。两份报告的 `commit` 必须与候选提交一致，`command` 分别为 `bash scripts/wf-ubuntu.sh ci` 和 `bash scripts/wf-ubuntu.sh worker`。
   - `environment` 填 `wf-ubuntu Docker offline`，`workspace` 和 `sourceSha256` 取自各自运行的输出。`checks` 是非空的脱敏检查结果字符串数组，`exitCode` 必须为数字 0。
3. 运行准入：`node scripts/ops-release.mjs gate "$EVIDENCE/release.json" "$EVIDENCE/prod.json"`。准入只验记录与证据的一致性，验不了审批人身份、日志真伪和远端备份是否可读。生产终端导出 `EVIDENCE`、`OKB_ENV=production` 和不带结尾斜线的 `OKB_SITE_URL`，清除 `CLOUDFLARE_ENV`、本地和模拟开关，再运行 `node scripts/ops-release.mjs production` 核对来源。`pnpm deploy` 和[上传脚本](../scripts/release-cloudflare.sh)都执行这道检查。

准入通过后按序发布：

1. 在同一提交的干净副本用本地库完成 OpenNext 构建。确认正式域名、`OKB_ENV=production`、生产密钥和原有 `PAYLOAD_SECRET`。先演练兼容迁移，再获准执行 `pnpm run deploy:database`。核对实际迁移表和旧版就绪。中断时先查库，不盲目重跑。
2. 从相同绝对路径上传构建。`TAG` 取准入输出，`SITE` 为生产来源。获准并刷新版本状态后运行准入命令，再运行 `OPEN_NEXT_DEPLOY=true pnpm exec wrangler deploy --config wrangler.jsonc --env='' --keep-vars --var OKB_ENV:production --var "OKB_SITE_URL:${SITE:?}" --tag "${TAG:?}"`。保存新旧版本 UUID、提交、迁移批次、备份编号和时间，核对 `deployments status`。复查就绪、业务告警、登录、阅读和媒体。真实资金操作另行授权。
3. 新版本故障时先冻结后续变更。确认当前版本仍是本次发布，旧 Worker 绑定、密钥和数据库兼容。获准后用准入输出的 `rollback` 运行 `pnpm exec wrangler rollback "${ROLLBACK:?}" --config wrangler.jsonc --message "${INCIDENT:?}"`。再次读取 `deployments status`，确认旧版本承接 100% 流量并重复业务核对。密钥有变化时停止并评估影响。Worker 回滚不撤销数据库迁移、R2 写入、收款或退款；数据库不兼容时先隔离写入，按[恢复到空资源](#恢复到空资源)处理或做向前修复。
