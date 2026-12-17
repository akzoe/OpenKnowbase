import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { confirmAction } from '../helpers/confirm'
import { login, test, verifyEmail } from '../helpers/login'

test.use({ screenshot: 'off', trace: 'off', video: 'off' })

test('管理后台七个入口进入对应业务页，普通读者只能回到我的知识库', async ({ page, adminPage }) => {
  await login(page, 'reader')
  const navigation = adminPage.getByRole('navigation', { name: '管理后台' })
  for (const [path, heading] of [
    ['/admin/users', '用户管理'],
    ['/admin/kbs', '知识库管理'],
    ['/admin/content-review', '内容审核'],
    ['/admin/orders', '订单管理'],
    ['/admin/support', '售后与举报'],
    ['/admin/reconciliation', '渠道对账'],
    ['/admin/finance', '创作者结算'],
  ]) {
    await navigation.getByRole('link', { name: heading }).click()
    await expect(adminPage).toHaveURL(path)
    await expect(adminPage.getByRole('heading', { level: 1 })).toHaveText(heading)
    await page.goto(path)
    await expect(page).toHaveURL('/account/library')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('我的知识库')
  }
})

test('新读者收到指定分成邀请后申请，管理员审核后才能看自己的收益', async ({ page, adminPage }) => {
  const name = `writer_${randomUUID().slice(0, 8)}`
  await page.goto('/login?mode=register&returnTo=%2Fcreator-onboarding')
  await verifyEmail(page, `${randomUUID()}@example.com`, randomUUID(), '注册并登录')
  await expect(page.getByRole('heading', { name: '暂未收到邀请' })).toBeVisible()
  const id = (await page.getByText(/请向平台提供账户编号/).innerText()).match(/#(\d+)/)?.[1]
  expect(id).toBeTruthy()
  const termsPage = `/admin/finance?creator=${id}`
  const stale = await adminPage.context().newPage()
  await stale.goto(termsPage)
  const earlier = stale.getByRole('form', { name: '登记创作者约定' })
  await earlier.getByLabel(/创作者分成百分比/).fill('68')
  await earlier.getByLabel(/双方确认的协议编号/).fill('旧窗口的登记依据')
  await adminPage.goto(termsPage)
  await adminPage.getByLabel(/创作者分成百分比/).fill('72.35')
  await adminPage.getByLabel(/双方确认的协议编号/).fill('试运营协议')
  await adminPage.getByRole('button', { name: '登记并邀请' }).click()
  await confirmAction(adminPage, '确定登记并邀请')
  await expect(adminPage.getByRole('main')).toContainText('72.35%')
  await earlier.getByRole('button', { name: '登记并邀请' }).click()
  await confirmAction(stale, '确定登记并邀请')
  await expect(earlier.getByRole('alert')).toContainText('请先核对最新分成约定')
  await expect(earlier.getByLabel(/双方确认的协议编号/)).toHaveValue('旧窗口的登记依据')
  await stale.close()
  await page.reload()
  await expect(page.getByRole('main')).toContainText('72.35%')
  await page.getByLabel('展示名称').fill(name)
  await page.locator('#username').fill(name)
  await page.getByLabel('创作者简介').fill('我记录不同街区的故事。')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByRole('heading', { name: '申请已提交' })).toBeVisible()
  await page.goto('/creator-earnings')
  await expect(page).toHaveURL('/creator-onboarding')
  await adminPage.goto(`/admin/users?q=${name}`)
  const row = adminPage.getByRole('article').filter({ hasText: name })
  await row.getByText('处理申请', { exact: true }).click()
  await row.getByRole('form', { name: '处理申请' }).getByLabel(/处理原因/).fill('资料与邀请一致')
  await row.getByRole('button', { name: '通过申请' }).click()
  await confirmAction(adminPage, '确定通过申请')
  await expect(row.getByText('分成与结算')).toBeVisible()
  await page.goto('/creator-dashboard')
  await page.getByRole('link', { name: '我的收益' }).click()
  await expect(page.getByRole('main')).toContainText('新订单分成比例 72.35%')
  await expect(page.getByRole('main')).toContainText('暂无收益记录')
})

test('创作者创建草稿并送审，审核通过后仍需主动开售', async ({ page, adminPage, request }) => {
  const title = `街区声景档案 ${randomUUID().slice(0, 8)}`
  async function publicMatches() {
    const response = await request.get('/api/discovery', { params: { q: title } })
    expect(response.status()).toBe(200)
    return (await response.json()).knowledgeBases
  }

  await login(page, 'creator', '/kb-create')
  await page.getByLabel('知识库名称').fill(title)
  await page.getByLabel('简介').fill('记录清晨的街市、午后的公园与深夜的末班车。')
  await page.getByLabel('分类').fill('城市人文')
  await page.getByLabel('30 天（元）').fill('28.50')
  await page.getByLabel('365 天（元）').fill('0')
  await page.getByRole('button', { name: '创建知识库' }).click()
  await expect(page).toHaveURL(/\/creator-products\/\d+/)
  const productPath = new URL(page.url()).pathname
  await expect(page.getByLabel('知识库名称')).toHaveValue(title)
  expect(await publicMatches()).toEqual([])

  const body = '天还没亮，窗外先响起了面包店卷帘门的声音。'
  await page.getByRole('link', { name: '新建笔记' }).click()
  await page.getByLabel('笔记标题').fill('清晨第一声')
  await page.getByLabel('摘要').fill('试着辨认街道苏醒时的声音。')
  await page.getByRole('radio', { name: '公开' }).check()
  await page.getByLabel('正文').fill(body)
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByRole('status')).toHaveText('笔记草稿已保存。')
  const noteId = new URL(page.url()).pathname.split('/').pop()
  const notePath = `/api/knowledge-notes/${noteId}`
  expect((await request.get(notePath)).status()).toBe(404)
  await page.getByRole('button', { name: '发布笔记' }).click()
  await confirmAction(page, '确定发布笔记')
  await expect(page).toHaveURL((url) => url.pathname === productPath)
  await expect(page.getByRole('status')).toHaveText('笔记已发布。')
  expect((await request.get(notePath)).status()).toBe(404)

  await page.getByRole('button', { name: '提交审核' }).click()
  await confirmAction(page, '确定提交审核')
  await expect(page.getByRole('main')).toContainText('待审核')
  await adminPage.goto('/admin/content-review')
  const review = adminPage.getByRole('article').filter({ hasText: title })
  await review.getByText('审核版本', { exact: true }).click()
  await review.getByRole('button', { name: '通过审核' }).click()
  await confirmAction(adminPage, '确定通过审核')
  await expect(adminPage.getByRole('status')).toContainText('操作成功')
  expect(await publicMatches()).toEqual([])

  await page.reload()
  const start = page.getByRole('button', { name: '开始销售' })
  const stop = page.getByRole('button', { name: '停止销售' })
  await start.click()
  await confirmAction(page, '确定开始销售')
  await expect(stop).toBeVisible()
  try {
    expect(await publicMatches()).toMatchObject([
      { title, purchaseHint: { termDays: 30, priceMinorUnits: 2850, currency: 'CNY' } },
    ])
    const published = await request.get(notePath)
    expect(published.status()).toBe(200)
    expect((await published.json()).note.content).toBe(body)
  } finally {
    await stop.click()
    await confirmAction(page, '确定停止销售')
    await expect(start).toBeVisible()
  }
  expect(await publicMatches()).toEqual([])
  await page.getByRole('link', { name: /清晨第一声/ }).click()
  await page.getByRole('button', { name: '撤回笔记' }).click()
  await confirmAction(page, '确定撤回笔记')
  await expect(page.getByRole('status')).toHaveText('笔记已撤回。')
  expect((await request.get(notePath)).status()).toBe(404)
})
