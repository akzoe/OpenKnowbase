# 极简写入 API

`/api/v1/integration` 是给脚本或内部工具使用的服务端接口，只做三件事：创建读者账户、在已有知识库下新增笔记、给笔记写评论。它不复用浏览器会话，也不放宽 Payload 集合权限。

## 启用

设置至少 24 位的随机密钥，然后重启进程：

```bash
# 本地 .env
OKB_API_KEY=$(openssl rand -hex 32)

# Cloudflare Worker
wrangler secret put OKB_API_KEY
```

未配置 `OKB_API_KEY` 时所有请求返回 `503 SERVICE_UNAVAILABLE`；密钥错误返回 `401 UNAUTHORIZED`。请求头统一使用 `x-api-key`。

## 约定

- 只接受服务端调用；没有 CORS 头，浏览器跨域请求会被拦截。
- 写请求要求 `content-type: application/json`。
- 响应沿用 v1 结构：`{"data": ..., "error": null, "meta": {"requestId": "..."}}`。
- 失败时 `error` 为 `{"code": "...", "message": "..."}`，常见状态码：`400` 参数错误、`401` 密钥错误、`404` 目标不存在、`405` 方法错误、`409` 冲突、`500` 内部错误、`503` 未配置。
- 这条接口不校验 `Origin`，密钥等同于管理员写入权限，不要放进前端代码。

## 创建用户

```bash
curl -sS -X POST http://127.0.0.1:3000/api/v1/integration/users \
  -H "x-api-key: $OKB_API_KEY" \
  -H 'content-type: application/json' \
  -d '{"phone":"13800000003","password":"reader-password-123","username":"reader_demo","displayName":"示例读者"}'
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `phone` | 是 | 中国大陆手机号，可带 `+86`；系统会派生内部登录邮箱 |
| `password` | 是 | 8–72 位，写入 Payload 的登录密码 |
| `username` | 否 | 2–30 位字母、数字或下划线，不能使用 `login`、`me` 等保留名 |
| `displayName` | 否 | 展示名，最长 60 字 |

固定创建 `role=reader`、`disabled=false` 的账户。创作者和管理员仍需人工开通，避免这条接口成为提权入口。

## 添加内容

内容的最小单位是笔记，必须挂在已经存在的知识库下：

```bash
curl -sS -X POST http://127.0.0.1:3000/api/v1/integration/notes \
  -H "x-api-key: $OKB_API_KEY" \
  -H 'content-type: application/json' \
  -d '{
    "knowledgeBaseId": 1,
    "title": "第一篇笔记",
    "summary": "一句话摘要",
    "body": "正文内容，支持换行。",
    "audience": "public",
    "status": "published"
  }'
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `knowledgeBaseId` | 是 | 已有知识库编号 |
| `title` / `summary` / `body` | 是 | 标题 200 字、摘要 500 字、正文 20 万字符以内 |
| `audience` | 否 | `public`（默认，试读公开）或 `members`（需购买授权） |
| `status` | 否 | `draft` 或 `published`（默认） |
| `position` | 否 | 排序序号；省略时取当前最大值加一 |

响应里的 `visibility` 告诉你这篇笔记是否真的能读到：

- `public`：公开可读；
- `members`：需要有 30 天或 365 天阅读授权；
- `draft`：草稿；
- `unpublished`：知识库还没有审核通过的版本，笔记暂时不可见；
- `restricted`：知识库被限制阅读。

这条接口不会修改知识库的售价、上架状态或审核版本。新笔记要出现在目录里，知识库本身必须已经发布。

## 添加和读取评论

评论写入 `comments` 表，`authorId` 和 `authorName` 二选一。带 `authorId` 时使用账户的展示名，不信任请求里的名字。

```bash
curl -sS -X POST http://127.0.0.1:3000/api/v1/integration/comments \
  -H "x-api-key: $OKB_API_KEY" \
  -H 'content-type: application/json' \
  -d '{"noteId":1,"authorId":3,"body":"这段写得很清楚。"}'

curl -sS "http://127.0.0.1:3000/api/v1/integration/comments?noteId=1&page=1&limit=50" \
  -H "x-api-key: $OKB_API_KEY"
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `noteId` | 是 | 笔记编号 |
| `body` | 是 | 评论正文，5000 字符以内 |
| `authorId` | 否 | 已启用用户的编号 |
| `authorName` | 否 | 游客评论的显示名；与 `authorId` 至少提供一个 |

`GET` 支持 `noteId`、`page`（默认 1）、`limit`（默认 50，最大 100），返回评论数组，并在 `meta` 中带分页信息。

## 限制

- 单键、无限流：密钥泄露后攻击者可以无限创建账户、笔记和评论。对外网开放前请加反向代理限流，或改成短期签名。
- 评论目前只有接口，没有站内展示和审核页面；需要展示时再按 `noteId` 读取。
- 用户创建只支持手机号账户；没有短信验证、找回密码或邮件通知。
- 所有写入都跳过 Payload 集合的常规访问控制，但保留字段校验和数据库约束。
