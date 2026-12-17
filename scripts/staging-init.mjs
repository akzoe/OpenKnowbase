import { execFileSync } from 'node:child_process'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPlatformProxy } from 'wrangler'
import { checkStaging } from './ops-staging.mjs'

const empty = `NOT EXISTS (SELECT 1 FROM users) AND NOT EXISTS (SELECT 1 FROM knowledge_bases)
  AND NOT EXISTS (SELECT 1 FROM orders) AND NOT EXISTS (SELECT 1 FROM notes)
  AND (SELECT name FROM payload_migrations ORDER BY id DESC LIMIT 1)='20261218_050000_reconciliation'`

export async function initializeFixtures(db, save) {
  if (await db.prepare(`SELECT ${empty} AS allowed`).first('allowed') !== 1) throw Error('需要已迁移的空库。')
  const accounts = [
    ['admin', 'stageadmin', '测试管理员'], ['creator', 'stageauthor', '观察练习室'],
    ['reader', 'stagereader', '测试读者甲'], ['reader', 'stageother', '测试读者乙'],
  ].map(([role, username, displayName]) => ({
    role, username, displayName, email: `${username}-${randomBytes(8).toString('hex')}@example.com`,
    password: randomBytes(24).toString('base64url'),
  }))
  const users = accounts.map(({ email, password, role, username, displayName }, i) => {
    const salt = randomBytes(32).toString('hex')
    const hash = 'pbkdf2-sha256-100k-v1:' + pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex')
    return db.prepare(`INSERT INTO users(id,email,role,username,display_name,salt,hash)
      VALUES (?,${i === 0 ? `CASE WHEN ${empty} THEN ? END` : '?'},?,?,?,?,?)`)
      .bind(i + 1, email, role, username, displayName, salt, hash)
  })
  await save(accounts)
  await db.batch([
    ...users,
    db.prepare(`INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason)
      VALUES(2,1,8000,'预生产测试，分成仅用于 Demo 验算')`),
    db.prepare(`INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,cover)
      VALUES(1,'街角观察练习（预生产测试）','用两次短观察，学会区分看见的事实和自己的猜测。仅供测试，请勿实际付款。',
        '城市人文',990,9900,2,'/covers/01.svg')`),
    db.prepare(`INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
      SELECT 1,id,title,description,category,price30,price365,'approved' FROM knowledge_bases WHERE id=1`),
    db.prepare(`INSERT INTO notes(base_id,title,summary,body,audience,status,position,published_at) VALUES
      (1,'先数，再猜','找一个街角，观察五分钟。','挑一个路口，记下五分钟里停下、转弯和直行的人数。把「三个人停下」写在左栏，把「他们在等人」写在右栏。左栏是观察，右栏留给下次验证。','public','published',1,strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      (1,'换个时段再看','回到同一地点，检验第一次的猜测。','把第二次的记录盖住，先写下自己的预测。再打开记录，圈出差异最大的一项。列出两个可能的解释，设计第三次观察。','members','published',2,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    db.prepare("UPDATE knowledge_bases SET effective_version_id=1,sale_status='active' WHERE id=1"),
    db.prepare(`INSERT INTO audit_events(actor_id,action,target,reason)
      VALUES(1,'staging.initialize','base:1','四个合成账户、一个测试商品、两篇测试笔记。无真实注册、签约或交易。')`),
  ])
}

async function main() {
  const [directory, action, ...extra] = process.argv.slice(2)
  if (!directory || action !== 'initialize-empty-staging' || extra.length) throw Error()
  const site = checkStaging(directory, process.env)
  const configPath = resolve(directory, 'wrangler.jsonc')
  const name = 'openknowbase-staging'
  const info = JSON.parse(execFileSync(fileURLToPath(new URL('../node_modules/.bin/wrangler', import.meta.url)),
    ['d1', 'info', name, '--config', configPath, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  if (info.name !== name || info.uuid !== process.env.OKB_STAGING_D1_ID) throw Error()
  const proxy = await getPlatformProxy({ configPath, environment: 'migrations', envFiles: [], remoteBindings: true, persist: false })
  try {
    if (proxy.env.OKB_ENV !== 'staging' || proxy.env.OKB_SITE_URL !== site) throw Error()
    const dir = join(homedir(), 'Library/Application Support/OpenKnowbase/staging')
    await initializeFixtures(proxy.env.D1, accounts => {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(join(dir, 'accounts.json'), JSON.stringify({ site, accounts }, null, 2), { mode: 0o600, flag: 'wx' })
    })
    console.log('预生产测试数据已写入。请核对四个角色登录及阅读权限。')
  } finally {
    await proxy.dispose()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('初始化未确认。请先检查预生产配置、迁移、已有数据及本机账户文件。不要直接重试。')
    process.exitCode = 1
  })
}
