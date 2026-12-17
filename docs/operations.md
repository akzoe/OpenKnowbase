# Cloudflare 发布与恢复

## 本机演练

按[本地运行](../README.md#本地运行)安装依赖。从仓库根目录执行。下面两条命令不连接云端。

```sh
node scripts/ops-recovery.mjs drill
pnpm run test:int tests/int/operations.int.spec.ts tests/int/maintenance.int.spec.ts
```

[演练脚本](../scripts/ops-recovery.mjs)在 `tmp/` 下使用临时配置，关闭远程绑定和持久化。它用 Wrangler 的本地 D1 导出机制保存一笔订单和一条授权，再从 SQL 文件恢复到第二个库。两个 R2 对象经本地文件恢复到另一个桶。检查外键、对象键、字节摘要、类型和自定义元数据。在副本退款后，副本撤权，原库仍有权限。成功输出 `ok=true`、`local=true`、`objects=2` 和 `refundRevoked=true`。结束时清除临时目录。

演练用小表和简化的退款触发器。[业务告警测试](../tests/int/operations.int.spec.ts)另用[真实迁移](../src/migrations/index.ts)建内存库。两者都不能证明云端备份可用。

## 预生产隔离

需要单独获准后才能创建资源、访问云端、发送邮件、操作商户、迁移或部署。下文中的云端命令供获准的操作人执行。每次先确认账号、目标和权限。使用 Bash，打开 `set -euo pipefail`。不要打开命令回显。

生产资源以原仓库的 [wrangler.jsonc](../wrangler.jsonc) 为准。预生产在同一 Cloudflare 账号内使用名为 `openknowbase-staging` 的独立 Worker、独立 D1 和独立 R2。预先核对 D1 名称和 UUID 的对应关系、桶的归属及 Worker 的路由。关闭按版本生成的预览网址。固定的 `workers.dev` 地址允许直接访问公开页面。[预生产入口](../scripts/staging-worker.mjs)保留应用的身份验证和权限检查，要求搜索引擎不要收录。Airwallex Demo 通知端点需要能收到签名回调。只用测试数据。

从干净的候选提交准备副本。使用独立终端，无本地模式、模拟支付、生产密钥或环境覆盖。设 `OKB_STAGING_D1_ID` 为新库的小写 UUID，`OKB_STAGING_SUBDOMAIN` 为账号的 `workers.dev` 子域标签。保留原仓库用于核对生产配置。

```bash
set -euo pipefail
root=$(pwd -P)
test -z "$(git status --porcelain)"
commit=$(git rev-parse HEAD)
export OKB_ENV=staging
stage=$(node scripts/ops-staging.mjs generate)
git archive "$commit" -- . ':(exclude)wrangler.jsonc' | tar -xf - -C "$stage"
stage_url=$(node scripts/ops-staging.mjs check "$stage")
```

[生成器](../scripts/ops-staging.mjs)只输出新目录。运行配置和 `env.migrations` 都绑定新库和新桶。仅迁移环境打开远程 D1。日常本地代理关闭远程读写，部署后的 Worker 使用原生绑定。`check` 按输入重新生成并逐字比较，再让 Wrangler 分别解析两套绑定。它拒绝额外的 Wrangler 配置、`.env` 和 `.dev.vars`，无法从本机核实云上资源归属。`check` 要用原仓库的脚本。

[Payload](../src/payload.config.ts)按工作目录寻找迁移配置。仅给部署命令加 `--config` 不能切换 Payload。禁止在原仓库用 `pnpm deploy` 发布预生产。已有的 [发布脚本](../scripts/release-cloudflare.sh)会查生产 Worker，也不要用于预生产。

在密钥管理器准备独立的 `PAYLOAD_SECRET`、Airwallex Demo 商户及其通知签名密钥。使用独立邮件发件域和 OAuth 应用，按[配置清单](launch.md)登记回调、商户及主备结算币种。支付补偿使用独立 `OKB_RECONCILE_SECRET`。由操作人把本次 Worker 所需密钥放入受保护的 Wrangler secrets 文件，绝对路径记为 `STAGE_SECRETS`，放在副本和仓库之外。禁止把文件写入日志或构建产物。后续部署保留同一环境的原密钥。

```bash
(
  cd "$stage"
  pnpm install --frozen-lockfile
  export OKB_SITE_URL="$stage_url"
  export PAYLOAD_SECRET="$(openssl rand -hex 32)"
  pnpm migrate
  pnpm exec opennextjs-cloudflare build
  node "$root/scripts/ops-staging.mjs" check "$stage"
  NODE_ENV=production OKB_REMOTE_MIGRATE=1 pnpm exec payload migrate
  node "$root/scripts/ops-staging.mjs" check "$stage"
  OPEN_NEXT_DEPLOY=true pnpm exec wrangler deploy --config wrangler.jsonc --env='' \
    --tag "okb-${commit:0:12}" --secrets-file "${STAGE_SECRETS:?}"
)
test "$(curl -sS -o /dev/null -w '%{http_code}' "$stage_url/")" = 200
node scripts/ops-release.mjs ready "$stage_url"
```

上面的随机值只供本地构建和迁移进程使用。`pnpm migrate` 准备副本的本地构建库。第一次远程迁移后还要通过获准的账号管理流程准备测试管理员、创作者、读者和可售内容。空库也能就绪。禁止复制生产数据或把 `pnpm seed` 指向远端。没有测试账号、商户或可用回调时停止准入。按[收款与退款手册](payments.md)完成试读、购买、签名回调、换设备阅读、退款和撤权，另测上传并读回头像。保留脱敏回执和预生产版本号。

### 初始化空白预生产站

只在已核对独立资源、完成迁移且没有业务数据的预生产库执行一次。沿用上文的环境和受检副本，从原仓库根目录运行。

```bash
node scripts/staging-init.mjs "$stage" initialize-empty-staging
```

[初始化脚本](../scripts/staging-init.mjs)核对 Wrangler 配置、数据库名称和 UUID。它先独占创建本机文件 `~/Library/Application Support/OpenKnowbase/staging/accounts.json`（0600），再用 Wrangler 的 `d1 execute --remote --file` 一次导入。文件只含测试资料及密码散列，权限 0600，用后从 `tmp/` 删除。导入会短暂占用数据库。写入内容包括管理员、创作者、两名读者、测试分成 80%、一个在售测试知识库和两篇笔记。首条写入再次核对空库。任何语句失败都回滚。脚本不会覆盖已有账户文件。若中断，先查 `staging.initialize` 审计和四个角色的记录，再核对本机文件，勿盲目重试或删除文件。

这些合成账户使用独立随机密码和不可收信的示例地址。仅在受信任的本机查看文件。不要上传、复制到仓库或发送给外部服务。更换 Payload 版本时核对 100000 次密码哈希格式。逐一验证登录和退出，管理员能查看订单，创作者能读取会员正文，两名未购读者只能试读。测试数据不代表完成注册、审核、签约或支付。真实邮件和购买另按[服务清单](staging-services.md)及[现场验收](pilot-acceptance.md)执行。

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

[检查脚本](../scripts/ops-release.mjs)退出 0 表示通过，1 表示告警，2 表示检查本身失败。管道任一步出错都应通知值班人。就绪要求 10 秒内直接返回 HTTP 200 和 `status=ready`。登录跳转、超时、缺表或无数据回执均不能放行。就绪查询不读 R2。建议每分钟查就绪，每五分钟查业务。先评估 D1 扫描成本。首次上线新表前先在预生产查业务，生产迁移后再查。

| 信号 | 处理 |
| --- | --- |
| 就绪失败或 `grant_mismatch` 大于 0 | 立即暂停发布。检查迁移、订单、买家、知识库和撤权。确认风险后由值班人按授权暂停受影响的购买或阅读入口。 |
| `revenue_mismatch` 大于 0 | 暂停对应结算。检查 Airwallex 和历史 Stripe 订单快照和收退款两侧分成记录。历史订单先核对[原协议](earnings.md)。 |
| `payment_issue` 或 `overdue` 大于 0 | 查 `/admin/orders` 和原渠道记录。后者表示开始支付或批准退款后超过 30 分钟仍待处理。不要重复付款或退款。 |
| `stalled_retry` 大于 0 | 有补偿任务过期超过 10 分钟。核对调度器和 `/api/internal/payments/reconcile` 的执行结果。该 POST 会写数据，不作健康探针。 |
| `unreviewed` 大于 0 | 到 `/admin/reconciliation` 核对未复核的差异。另查最近一次对账是否完成，未运行对账也会得到零差异。 |
| Worker 日志出现 `payment.storage_unavailable`、`payment.notification_failed`、`payment.reconciliation_unavailable` | 立即核对存储、签名通知或补偿执行情况。按 `transaction.failed` 的操作类型观察失败数量。检查 Worker 异常、5xx、D1 错误和 R2 失败率。 |

日志只保留环境、版本、时间、操作和汇总数。避免收集请求正文、邮箱、手机号、验证码、登录凭据和支付回执全文。预生产配置开启 Workers Observability。生产需另行确认采集、告警接收人和断流报警，做一次获准的告警送达测试。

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

从干净的生产候选提交执行。生产操作用干净终端，清除预生产环境变量。`stage` 指向已核验的预生产副本。每个候选使用独立受保护的 `EVIDENCE` 目录。按[扩大检查范围](verification.md#扩大检查范围)运行同一提交的 CI 和 Worker 检查，保存脱敏的成功记录为 `ci` 和 `worker`。另存本次预生产验收 `stagingSmoke`、生产备份 `backupManifest` 和本机演练 `restoreDrill`。文件名没有扩展名。`stagingSmoke` 使用 JSON，含完整 `commit`、预生产 Worker UUID `version` 和五个布尔值 `ready`、`purchase`、`refund`、`revoked`、`media`。逐项按实际结果填写。

```bash
set -euo pipefail
node scripts/ops-recovery.mjs drill > "${EVIDENCE:?}/restoreDrill"
pnpm exec wrangler deployments status --config "$stage/wrangler.jsonc" --json > "$EVIDENCE/stage.json"
pnpm exec wrangler deployments status --config wrangler.jsonc --json > "$EVIDENCE/prod.json"
(cd "$EVIDENCE" && shasum -a 256 ci worker stagingSmoke backupManifest restoreDrill)
```

把以下字段写入 `EVIDENCE/release.json`，未通过时保留失败结果。审批人核对记录原件、测试范围、备份和旧版对新表结构的兼容性。

| 字段 | 值 |
| --- | --- |
| `format`、`commit` | 数字 `1` 和完整 Git 提交号 |
| `staging`、`rollback` | 分别为预生产和生产当前承接 100% 流量的 Worker 版本 UUID，取自 `versions[0].version_id` |
| `checkedAt`、`approval` | 最后复核的 UTC ISO 时间和本次变更批准单号 |
| `ci`、`worker`、`stagingSmoke`、`backupManifest`、`restoreDrill` | 各同名文件的 SHA-256 小写十六进制摘要 |
| `migrationBackwardCompatible`、`alertsClear` | 旧版兼容新库、当前无未处理告警，均须为布尔值 `true` |

```bash
node scripts/ops-release.mjs gate "$EVIDENCE/release.json" "$EVIDENCE/stage.json" "$EVIDENCE/prod.json"
```

准入仅核对本地证据。它检查工作树、提交、两份版本状态、五个文件摘要、结构化结果和一小时复核时限。它不验证审批人身份、云端实况或 CI 日志真伪。变更窗口内禁止并行发布。操作前刷新两份状态再跑准入。在生产终端导出 `EVIDENCE`、`OKB_ENV=production` 和不带末尾斜线的 HTTPS 来源 `OKB_SITE_URL`，清除 `CLOUDFLARE_ENV`、本地和模拟开关。用 `node scripts/ops-release.mjs production` 只检查，不上传。`pnpm deploy` 的数据库和应用步骤、[上传脚本](../scripts/release-cloudflare.sh)会先执行同一检查。直接调用 Wrangler 不会自动检查。上传独立构建时还须核实其来源提交。

1. 在同一提交的干净生产副本用本地库完成 OpenNext 构建。确认正式域名、`OKB_ENV=production`、生产密钥和原有 `PAYLOAD_SECRET`。先演练兼容迁移，再获准执行 `pnpm run deploy:database`。核对实际迁移表和旧版就绪。中断时先查库，禁止盲目重跑。
2. 从相同绝对路径上传构建。`TAG` 取自准入输出，`SITE` 为生产来源。获准并刷新版本状态后运行 `node scripts/ops-release.mjs production && OPEN_NEXT_DEPLOY=true pnpm exec wrangler deploy --config wrangler.jsonc --env='' --keep-vars --var OKB_ENV:production --var "OKB_SITE_URL:${SITE:?}" --tag "${TAG:?}"`。核对 `deployments status` 并保存新版本 UUID、旧版本 UUID、提交、迁移批次、备份编号和时间。复查就绪、业务告警、登录、阅读和媒体。真实资金操作另行授权。
3. 新版本故障时先冻结后续变更。确认当前版本仍是本次发布，旧 Worker 绑定、密钥和数据库兼容。获准后用准入输出的 `rollback` 运行 `pnpm exec wrangler rollback "${ROLLBACK:?}" --config wrangler.jsonc --message "${INCIDENT:?}"`。再次读取 `deployments status`，确认旧版本承接 100% 流量，重复业务核对。密钥有变化时停止并评估影响。Worker 回滚不会撤销数据库迁移、R2 写入、收款或退款。数据库不兼容时先隔离写入，按[恢复到空资源](#恢复到空资源)处理或做向前修复。
