import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function editorial({ browser, check, base, dir }) {
  const editorPassword = process.env.ECO_DEMO_PASSWORD || 'Demo@2026'
  const runTag = randomUUID().replaceAll('-', '').slice(0, 8)
  const publishedArticleIds = new Set()

  const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const authorCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const strangerCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const editorCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  const authorPage = await authorCtx.newPage()
  const editorPage = await editorCtx.newPage()
  authorPage.setDefaultTimeout(12000)
  editorPage.setDefaultTimeout(12000)

  const apiCall = async (ctx, path, data, expectedStatus = 200) => {
    const url = `${base}/news/api/${path}`
    const res = data === undefined
      ? await ctx.request.get(url)
      : await ctx.request.post(url, { data })
    const text = await res.text()
    let json = {}
    try {
      json = text ? JSON.parse(text) : {}
    } catch {
      json = { raw: text }
    }
    if (expectedStatus !== null) {
      assert.equal(res.status(), expectedStatus, `${path} -> ${res.status()} (expected ${expectedStatus}): ${text.slice(0, 160)}`)
    }
    return { status: res.status(), json }
  }

  const registerQa = async (ctx, prefix) => {
    const username = `${prefix}${randomUUID().replaceAll('-', '').slice(0, 7)}`
    const password = `Qa@${randomUUID().replaceAll('-', '').slice(0, 10)}`
    const { json } = await apiCall(ctx, 'register', { username, password }, 200)
    assert.equal(json.role, 'USER')
    return { username, password, id: json.id }
  }

  const loginEditor = async (ctx) => {
    const { json } = await apiCall(
      ctx,
      'login',
      { username: 'editor', password: editorPassword, remember: false, auto: false },
      200
    )
    assert.equal(json.role, 'EDITOR')
    return json
  }

  const proof = async (page, item, name, width = 390) => {
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `${name} 在 ${width}px 存在横向溢出`
    )
    item.shot = `${name}-${width}.jpg`
    await page.screenshot({ path: `${dir}/${item.shot}`, quality: 88, animations: 'disabled' })
  }

  let uiSubmissionId = 0
  let uiArticleId = 0

  try {
    await registerQa(authorCtx, 'edqa')
    await registerQa(strangerCtx, 'edot')
    await loginEditor(editorCtx)

    // 1. 权限边界、输入校验、跨账号隔离、严禁自审与并发审批冲突
    await check('资讯投稿 · 权限隔离、校验拦截、严禁自审与并发审批冲突', async () => {
      // 未登录拦截
      await apiCall(guestCtx, 'local/editorial?scope=mine', undefined, 401)
      await apiCall(guestCtx, 'local/editorial/draft', { title: '未登录草稿' }, 401)

      // 普通用户禁止进入审稿队列或执行审核决策
      await apiCall(authorCtx, 'local/editorial?scope=review', undefined, 403)
      await apiCall(authorCtx, 'local/editorial/decision', { id: 1, version: 1, action: 'approve' }, 403)

      // 非法封面路径与缺字段拦截
      await apiCall(
        authorCtx,
        'local/editorial/draft',
        { channel: 'audio', title: '非法封面校验', coverImage: 'https://evil.example/x.jpg', content: '测试内容' },
        400
      )
      await apiCall(
        authorCtx,
        'local/editorial/draft',
        { channel: 'audio', title: '路径穿越校验', coverImage: '/news/images/../secret.jpg', content: '测试内容' },
        400
      )
      await apiCall(
        authorCtx,
        'local/editorial/submit',
        { channel: 'audio', title: '太短', summary: '摘要太短', content: '正文不足三十字', coverImage: '/news/images/news-audio.jpg' },
        400
      )

      // 草稿跨账号隔离
      const draftRes = await apiCall(
        authorCtx,
        'local/editorial/draft',
        {
          channel: 'sports',
          title: `隔离草稿 ${runTag}`,
          summary: '这是仅归属作者本人的隔离草稿摘要内容。',
          content: '第一段：这是作者本人保存的草稿正文，用于验证跨账号不可读取、修改、送审或删除。',
          coverImage: '/news/images/news-sports.jpg',
          tags: '测试隔离'
        },
        200
      )
      const draftId = draftRes.json.item.id
      assert.ok(draftId > 0)
      await apiCall(strangerCtx, `local/editorial/${draftId}`, undefined, 404)
      await apiCall(strangerCtx, 'local/editorial/draft', { id: draftId, title: '越权篡改' }, 404)
      await apiCall(strangerCtx, 'local/editorial/delete', { id: draftId }, 404)
      // 编辑器也不可查看他人未送审草稿
      await apiCall(editorCtx, `local/editorial/${draftId}`, undefined, 404)

      // 严禁自审：编辑本人提交的稿件禁止自己审批或退回
      const selfSub = await apiCall(
        editorCtx,
        'local/editorial/submit',
        {
          channel: 'camera',
          title: `编辑自审拦截验证 ${runTag}`,
          summary: '用于验证系统严格禁止编辑审核本人提交的稿件。',
          content: '这是编辑本人以投稿流程提交的测试正文，长度超过三十字，仅用于校验后端严禁自审的权限拦截。',
          coverImage: '/news/images/news-camera.jpg',
          tags: '自审校验'
        },
        200
      )
      const selfItem = selfSub.json.item
      await apiCall(
        editorCtx,
        'local/editorial/decision',
        { id: selfItem.id, version: selfItem.version, action: 'approve' },
        403
      )
      await apiCall(
        editorCtx,
        'local/editorial/decision',
        { id: selfItem.id, version: selfItem.version, action: 'reject', reason: '尝试自审退回' },
        403
      )

      // 并发双审批仅一次成功，另一次返回 409
      const raceSub = await apiCall(
        authorCtx,
        'local/editorial/submit',
        {
          id: draftId,
          version: draftRes.json.item.version,
          channel: 'sports',
          title: `并发审批测试 ${runTag}`,
          summary: '用于验证数据库事务加锁与版本号防并发双发。',
          content: '这是用于验证编辑部并发审批控制的正文内容，确保同一版本仅允许一次成功发布并产生唯一文章。',
          coverImage: '/news/images/prod-1-shoe.jpg',
          tags: '并发验证'
        },
        200
      )
      const raceItem = raceSub.json.item
      // 退回未填理由拦截
      await apiCall(
        editorCtx,
        'local/editorial/decision',
        { id: raceItem.id, version: raceItem.version, action: 'reject', reason: '' },
        400
      )
      const [r1, r2] = await Promise.all([
        apiCall(editorCtx, 'local/editorial/decision', { id: raceItem.id, version: raceItem.version, action: 'approve' }, null),
        apiCall(editorCtx, 'local/editorial/decision', { id: raceItem.id, version: raceItem.version, action: 'approve' }, null)
      ])
      const statuses = [r1.status, r2.status].sort()
      assert.deepEqual(statuses, [200, 409], `并发审批预期 [200, 409]，实际 ${statuses.join(',')}`)
      const winner = r1.status === 200 ? r1.json : r2.json
      assert.ok(winner.articleId > 0)
      publishedArticleIds.add(winner.articleId)
      // 立即撤回并发测试稿，避免干扰后续页面检查
      await apiCall(editorCtx, 'local/editor', { id: winner.articleId, withdrawn: true }, 200)
      publishedArticleIds.delete(winner.articleId)
      return '401/403/400/404/严禁自审/并发409 全部通过'
    })

    // 2. 端到端 UI 闭环：草稿 -> 选封面 -> 预览 -> 送审 -> 退回理由 -> 修改重提 -> 审批发布 -> 真实信息流与详情
    await check(
      '资讯投稿 · 草稿、封面预览、退回重提、审批发布与真实详情（390/768/1440）',
      async (item) => {
        const draftTitle = `QA 声学实测：主动降噪耳压优化观察 ${runTag}`
        const revisedTitle = `QA 声学实测（修订版）：通透度与耳压优化 ${runTag}`
        const rejectReason = '请补充 80Hz-400Hz 低频段实测结论并优化标题'

        await authorPage.goto(`${base}/news/#/contribute`)
        await authorPage.locator('#ed-title').waitFor()
        await authorPage.locator('#ed-channel').selectOption('audio')
        await authorPage.locator('#ed-title').fill(draftTitle)
        await authorPage.locator('#ed-summary').fill('针对通勤场景下的宽频降噪与通透人声自然度，记录三周真实佩戴体验与听感变化。')
        await authorPage.locator('#ed-tags').fill('声学评测,降噪耳机')
        await authorPage.locator('#ed-content').fill(
          '## 佩戴与耳压实测\n\n在早高峰地铁与高铁车厢连续佩戴两小时后，新一代自适应降噪明显降低了耳膜压迫感，低频轰鸣收敛平滑。\n\n> 通透模式下人声还原自然，安全测试标签 <script>window.__edXss=1</script> 应按纯文本转义。'
        )
        // 选择非默认封面
        await authorPage.locator('.cover-opt').filter({ hasText: '旗舰头戴降噪' }).first().click()
        // 保存草稿并刷新验证持久化
        await authorPage.getByTestId('editorial-save-draft').click()
        await authorPage.locator('.mine-item').filter({ hasText: draftTitle }).first().waitFor()
        await authorPage.reload()
        const mineCard = authorPage.locator('.mine-item').filter({ hasText: draftTitle }).first()
        await mineCard.waitFor()
        const mineTestId = await mineCard.getAttribute('data-testid')
        uiSubmissionId = Number((mineTestId || '').replace('mine-item-', ''))
        assert.ok(uiSubmissionId > 0)
        await mineCard.click()

        // 实时预览与 390px 截图
        await authorPage.getByTestId('editorial-preview-toggle').click()
        await authorPage.getByTestId('editorial-preview').getByText(draftTitle).waitFor()
        assert.equal(await authorPage.evaluate(() => Boolean(window.__edXss)), false)
        await proof(authorPage, item, 'editorial-contribute', 390)

        // 返回编辑并提交审核
        await authorPage.getByText('返回编辑', { exact: true }).click()
        await authorPage.getByTestId('editorial-submit').click()
        await authorPage.getByText('稿件审核中').waitFor()

        // 未审核前不可在公开信息流可见
        const beforeList = await apiCall(guestCtx, `local/articles?q=${encodeURIComponent(runTag)}`, undefined, 200)
        assert.equal(beforeList.json.items.length, 0)

        // 编辑进入审稿台（390px）：先校验空退回理由拦截，再填写理由退回
        await editorPage.goto(`${base}/news/#/editor`)
        const search=editorPage.getByLabel('查找来稿')
        await search.fill('missing-'+runTag)
        await editorPage.getByText('未找到匹配来稿').waitFor()
        await search.fill(draftTitle)
        await editorPage.getByLabel('审稿频道').selectOption('audio')
        await editorPage.getByText('默认排序',{exact:true}).click()
        await editorPage.getByText('清除筛选',{exact:true}).click()
        const reviewCard = editorPage.getByTestId(`review-item-${uiSubmissionId}`)
        await reviewCard.waitFor()
        await reviewCard.click()
        await editorPage.getByTestId('review-reject').click()
        await editorPage.locator('[role="alert"]').filter({ hasText: '退回修改请填写具体理由' }).waitFor()
        await editorPage.getByTestId('review-reason').fill(rejectReason)
        await proof(editorPage, item, 'editorial-review', 390)
        const [rejectResp] = await Promise.all([
          editorPage.waitForResponse((r) => r.url().endsWith('/editorial/decision') && r.request().method() === 'POST'),
          editorPage.getByTestId('review-reject').click()
        ])
        assert.equal(rejectResp.status(), 200)
        assert.equal((await rejectResp.json()).item.status, 'REJECTED')

        // 作者看到退回理由 -> 修改标题与正文 -> 重新送审
        await authorPage.reload()
        await authorPage.getByTestId(`mine-item-${uiSubmissionId}`).click()
        await authorPage.locator('.banner-reject').getByText(rejectReason).waitFor()
        await authorPage.locator('#ed-title').fill(revisedTitle)
        await authorPage.locator('#ed-content').fill(
          '## 80Hz-400Hz 实测结论\n\n补测数据显示在 80Hz 至 400Hz 轨道共振频段降噪深度稳定，同时人声频段保持清晰自然，久戴无明显闷堵。\n\n> 安全转义检查：<script>window.__edXss=1</script> 不会被执行。'
        )
        await authorPage.getByTestId('editorial-submit').click()
        await authorPage.getByText('稿件审核中').waitFor()

        // 编辑检查 768px & 1440px 无溢出并审批发布
        for (const width of [768, 1440]) {
          await editorPage.setViewportSize({ width, height: 900 })
          await editorPage.reload()
          await editorPage.getByTestId(`review-item-${uiSubmissionId}`).click()
          await editorPage.locator('.det-title').filter({ hasText: revisedTitle }).waitFor()
          assert.ok(await editorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        }
        await proof(editorPage, item, 'editorial-review', 1440)
        const [approveResp] = await Promise.all([
          editorPage.waitForResponse((r) => r.url().endsWith('/editorial/decision') && r.request().method() === 'POST'),
          editorPage.getByTestId('review-approve').click()
        ])
        assert.equal(approveResp.status(), 200)
        const approvedJson = await approveResp.json()
        uiArticleId = Number(approvedJson.articleId || 0)
        assert.ok(uiArticleId > 0)
        publishedArticleIds.add(uiArticleId)

        // 校验进入真实信息流与文章详情（安全转义、无 XSS）
        await authorPage.goto(`${base}/news/#/?q=${encodeURIComponent(runTag)}`)
        await authorPage.locator('.feed-card').filter({ hasText: revisedTitle }).first().waitFor()
        await authorPage.goto(`${base}/news/#/article/${uiArticleId}`)
        await authorPage.locator('.art-title').filter({ hasText: revisedTitle }).waitFor()
        await authorPage.locator('.art-content h2').filter({ hasText: '80Hz-400Hz 实测结论' }).waitFor()
        assert.equal(await authorPage.locator('.art-content script').count(), 0)
        assert.equal(await authorPage.evaluate(() => Boolean(window.__edXss)), false)
        assert.ok(await authorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        return `投稿 #${uiSubmissionId} -> 正式报道 #${uiArticleId} 闭环通过`
      },
      { page: editorPage }
    )

    // 3. 旧版撤稿 / 恢复接口与新版审稿台双向同步兼容
    await check('资讯投稿 · 撤稿与恢复双向兼容并清理测试稿', async () => {
      assert.ok(uiArticleId > 0 && uiSubmissionId > 0)
      // 通过旧版 /api/local/editor 撤稿
      await apiCall(editorCtx, 'local/editor', { id: uiArticleId, withdrawn: true }, 200)
      await apiCall(guestCtx, `local/articles/${uiArticleId}`, undefined, 404)
      const afterWithdraw = await apiCall(editorCtx, `local/editorial/${uiSubmissionId}`, undefined, 200)
      assert.equal(afterWithdraw.json.item.status, 'WITHDRAWN')

      // 通过新版审稿决策恢复发布
      await apiCall(
        editorCtx,
        'local/editorial/decision',
        { id: uiSubmissionId, version: afterWithdraw.json.item.version, action: 'restore' },
        200
      )
      const restored = await apiCall(guestCtx, `local/articles/${uiArticleId}`, undefined, 200)
      assert.equal(restored.json.id, uiArticleId)

      // 最终撤回测试稿，保持线上信息流干净
      const afterRestore = await apiCall(editorCtx, `local/editorial/${uiSubmissionId}`, undefined, 200)
      await apiCall(
        editorCtx,
        'local/editorial/decision',
        { id: uiSubmissionId, version: afterRestore.json.item.version, action: 'withdraw', reason: 'QA 测试完成自动撤回' },
        200
      )
      await apiCall(guestCtx, `local/articles/${uiArticleId}`, undefined, 404)
      publishedArticleIds.delete(uiArticleId)
      return '旧 /editor 与新 /editorial 撤稿/恢复双向一致，测试稿已撤回'
    })
  } finally {
    // 兜底确保任何测试发布的报道都被撤回，不污染公开信息流
    for (const aid of publishedArticleIds) {
      await editorCtx.request.post(`${base}/news/api/local/editor`, { data: { id: aid, withdrawn: true } }).catch(() => {})
    }
    await Promise.allSettled([guestCtx.close(), authorCtx.close(), strangerCtx.close(), editorCtx.close()])
  }
}
