# Cloudflare 发布与恢复

## 本机演练

按[本地运行](../README.md#本地运行)安装依赖。从仓库根目录执行。下面两条命令不连接云端。

```sh
node scripts/ops-recovery.mjs drill
pnpm run test:int tests/int/operations.int.spec.ts tests/int/maintenance.int.spec.ts
```

[演练脚本](../scripts/ops-recovery.mjs)在 `tmp/` 下使用临时配置，关闭远程绑定和持久化。它用 Wrangler 的本地 D1 导出机制保存一笔订单和一条授权，再从 SQL 文件恢复到第二个库。两个 R2 对象经本地文件恢复到另一个桶。检查外键、对象键、字节摘要、类型和自定义元数据。在副本退款后，副本撤权，原库仍有权限。成功输出 `ok=true`、`local=true`、`objects=2` 和 `refundRevoked=true`。结束时清除临时目录。

演练用小表和简化的退款触发器。[业务告警测试](../tests/int/operations.int.spec.ts)另用[真实迁移](../src/migrations/index.ts)建内存库。两者都不能证明云端备份可用。

## 生产前预览

只使用 Ubuntu 隔离预览和生产站。旧预生产站退出发布流程，不再部署、验收或读取其数据。保留旧资源，清理另行授权。

按[扩大检查范围](verification.md#扩大检查范围)运行 ci 和 worker。前者在临时 Next.js 服务上验证浏览、沙盒购买、退款与撤权。后者在本地 Worker 验证就绪、登录、媒体、阅读和重启。两者都使用临时数据。不得向生产库写入样例或开启模拟支付。需要人工查看时用项目的 Ubuntu 预览和隧道。

真实邮件、OAuth、支付和签名回调另按[现场验收](pilot-acceptance.md)核实。预览通过只证明本地流程可用。

## 就绪与业务告警

试运营建议用[现有定时器和心跳告警](launch.md#定时补偿和告警)。

从目标环境的副本运行。把 `SITE` 设为该环境 HTTPS 来源，不带结尾斜线。使用只读权限。以下命令会访问远端。接入监控时让两项独立运行，分别保存退出码。这里不创建定时任务，也不发送通知。

```bash
set -euo pipefail
node scripts/ops-release.mjs ready "${SITE:?}"
sql=$(node scripts/ops-release.mjs sql)
pnpm exec wrangler d1 execute D1 --remote --config wrangler.jsonc --command "$sql" --json |
  node scripts/ops-release.mjs business
```

[检查脚本](../scripts/ops-release.mjs)退出 0 表示通过，1 表示告警，2 表示检查本身失败。管道任一步出错都应通知值班人。就绪要求 10 秒内直接返回 HTTP 200 和 `status=ready`。登录跳转、超时、缺表或无数据回执均不能放行。就绪查询不读 R2。建议每分钟查就绪，每五分钟查业务。先评估 D1 扫描成本。首次上线新表前先在隔离的迁移副本查业务，生产迁移后再查。

| 信号 | 处理 |
| --- | --- |
| 就绪失败或 `grant_mismatch` 大于 0 | 立即暂停发布。检查迁移、订单、买家、知识库和撤权。确认风险后由值班人按授权暂停受影响的购买或阅读入口。 |
| `revenue_mismatch` 大于 0 | 暂停对应结算。检查 Airwallex 和历史 Stripe 订单快照和收退款两侧分成记录。历史订单先核对[原协议](earnings.md)。 |
| `payment_issue` 或 `overdue` 大于 0 | 查 `/admin/orders` 和原渠道记录。后者表示结账超过 30 分钟仍缺会话号或补偿计划，或批准退款超过 30 分钟仍在处理。不要重复付款或退款。 |
| `stalled_retry` 大于 0 | 补偿逾期超过 10 分钟。待付款项同时进入后台核对队列。核对调度器和 `/api/internal/payments/reconcile` 的执行结果。该 POST 会写数据，不作健康探针。 |
| `unreviewed` 大于 0 | 到 `/admin/reconciliation` 核对未复核的差异。每天另按[对账步骤](reconciliation.md#开始前)确认目标环境和结算日有成功批次。没有批次或读取失败都记为未核对，即使差异数为零。 |
| Worker 日志出现 `payment.storage_unavailable`、`payment.notification_failed`、`payment.reconciliation_unavailable` | 立即核对存储、签名通知或补偿执行情况。按 `transaction.failed` 的操作类型观察失败数量。检查 Worker 异常、5xx、D1 错误和 R2 失败率。 |

日志只保留环境、版本、时间、操作和汇总数。避免收集请求正文、邮箱、手机号、验证码、登录凭据和支付回执全文。生产需另行确认采集、告警接收人和断流报警，做一次获准的告警送达测试。

## D1 与 R2 备份

建议每日及迁移前做一次完整备份。目标为最多丢失 24 小时数据、两小时内恢复服务，先用实际容量演练确认。保留期由数据负责人按隐私和注销政策确认。保留多代加密副本，限制读写，定期演练恢复和到期清除。D1 Time Travel 保留窗口取决于账号计划。

在目标副本核对 Worker 版本、D1 UUID 和 R2 桶。先获准暂停写入，包括后台、脚本、回调、补偿和媒体上传。记录 UTC 起点、待补事件和关键表行数。若无法暂停，记录跨存储不一致风险，不能把两份副本当作同一时点。用独立备份账号和上锁的目标桶。准备支持 S3 元数据的 rclone，配置源端只读、目标端只写新备份并可回读。`SOURCE` 是 `remote:源桶`，`VAULT` 是另一账号的 `remote:备份桶`。`SNAPSHOT` 为受保护磁盘上尚不存在的绝对目录。不要存入项目。

```bash
set -euo pipefail
umask 077
mkdir "${SNAPSHOT:?}"
run=$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 8)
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

`rclone check --download` 比较对象字节。`manifest` 核对路径、大小、MIME 类型和元数据，忽略复制时间字段，再记录清单与 SQL 的 SHA-256。在独立受保护位置保存 `backupManifest` 和 `objects.sha256` 的摘要、备份编号和命令结果。核实对象数量，意外空桶或导出缺表时停止。`--immutable` 不能替代存储端保留锁。确认备份完整后再恢复写入，记录 UTC 结束时间。中断后保留不完整副本，另起新编号。

### 恢复到空资源

先核对备份编号。`TRUSTED_CHECKSUMS` 指向备份时在 `SNAPSHOT` 目录内运行 `shasum -a 256 backupManifest objects.sha256` 后独立保存的结果，使用绝对路径。从 `control` 下载到新的受保护目录 `RESTORED`。授权后准备隔离的新空 D1 和新空桶。`RECOVERY_CONFIG` 是只绑定新库的独立 Wrangler 配置，`TARGET` 是新桶。由第二人核对账号、UUID、桶、空表、空对象和权限。禁止指向在线库、原桶或备份桶。凭据只允许写新资源。含真实数据的恢复环境不得开放公网或外发消息。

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

外键检查必须返回零行。核对迁移表、触发器、订单、授权、退款、审计、补偿队列和媒体数量。用隔离 Worker 检查就绪、业务告警、头像与媒体读回。先对账和补齐备份后的支付、撤权及注销变更，再评估切换。记录恢复耗时、实际丢失窗口和差异。失败时保留现场，不把 SQL 重放到半成品库。原库 Time Travel 会覆盖后续写入，须另行获准并先保存当前库及书签。它不会回退 R2、商户或邮件服务。

## 版本准入与回滚

从干净的生产候选提交执行。用独立受保护的 EVIDENCE 目录保存同一候选的 Ubuntu 验收结果、备份和恢复演练。禁止并行发布。操作前刷新生产状态并核对来源、绑定及版本。

```bash
set -euo pipefail
umask 077
node scripts/ops-recovery.mjs drill > "$EVIDENCE/restoreDrill"
pnpm exec wrangler deployments status --config wrangler.jsonc --json | node -e 'const {versions}=JSON.parse(require("node:fs").readFileSync(0)); console.log(JSON.stringify({versions}))' > "$EVIDENCE/prod.json"
(cd "$EVIDENCE" && shasum -a 256 ci worker previewSmoke backupManifest restoreDrill)
```

- `ci` 和 `worker` 保存脱敏结果，包括提交、快照摘要、执行位置、通过项和退出码。任一步失败或未执行时停止。
- `previewSmoke` 为 JSON。填写完整提交号 `commit`、`environment=ubuntu-local`、`payments=sandbox`、两份报告的 SHA-256 摘要 `ci` 和 `worker`。按实际结果填写布尔值 `ready`、`purchase`、`refund`、`revoked`、`media`，全部通过才可发布。
- `release.json` 使用 `format=2`。填写 `commit`、正式 HTTPS 来源 `origin`、生产 100% 流量版本号 `rollback`、UTC 复核时间 `checkedAt`、批准单号或本次明确发布指令的记录引用 `approval`。兼容性和告警检查通过后将 `migrationBackwardCompatible`、`alertsClear` 设为 true。写入上述五个同名文件的 SHA-256 小写十六进制摘要。

运行 `node scripts/ops-release.mjs gate "$EVIDENCE/release.json" "$EVIDENCE/prod.json"`。准入检查工作树、提交、回退版本、五个摘要、结构化结果和一小时复核时限。它不能验证审批人身份或日志真伪。生产终端导出 `EVIDENCE`、`OKB_ENV=production` 和不带末尾斜线的 `OKB_SITE_URL`，清除 `CLOUDFLARE_ENV`、本地和模拟开关。`node scripts/ops-release.mjs production` 还核对来源。`pnpm deploy` 和[上传脚本](../scripts/release-cloudflare.sh)都执行该检查。

1. 在同一提交的干净生产副本用本地库完成 OpenNext 构建。确认正式域名、`OKB_ENV=production`、生产密钥和原有 `PAYLOAD_SECRET`。先演练兼容迁移，再获准执行 `pnpm run deploy:database`。核对实际迁移表和旧版就绪。中断时先查库，禁止盲目重跑。
2. 从相同绝对路径上传构建。`TAG` 取自准入输出，`SITE` 为生产来源。获准并刷新版本状态后运行 `node scripts/ops-release.mjs production && OPEN_NEXT_DEPLOY=true pnpm exec wrangler deploy --config wrangler.jsonc --env='' --keep-vars --var OKB_ENV:production --var "OKB_SITE_URL:${SITE:?}" --tag "${TAG:?}"`。核对 `deployments status` 并保存新版本 UUID、旧版本 UUID、提交、迁移批次、备份编号和时间。复查就绪、业务告警、登录、阅读和媒体。真实资金操作另行授权。
3. 新版本故障时先冻结后续变更。确认当前版本仍是本次发布，旧 Worker 绑定、密钥和数据库兼容。获准后用准入输出的 `rollback` 运行 `pnpm exec wrangler rollback "${ROLLBACK:?}" --config wrangler.jsonc --message "${INCIDENT:?}"`。再次读取 `deployments status`，确认旧版本承接 100% 流量，重复业务核对。密钥有变化时停止并评估影响。Worker 回滚不会撤销数据库迁移、R2 写入、收款或退款。数据库不兼容时先隔离写入，按[恢复到空资源](#恢复到空资源)处理或做向前修复。
