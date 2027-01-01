import assert from 'node:assert/strict'

export async function videoUX({ browser, check, base, dir }) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce'
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(12000)

  const checkNoOverflow = async (label) => {
    const ok = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    assert.ok(ok, `${label} 出现横向溢出`)
  }

  try {
    await check(
      '视频 · 发现筛选、播放偏好记忆、可取消连播倒计时与异常回退（390/768/1440）',
      async (item) => {
        // 1. 发现页 390px 分类 + 快速时长筛选与一键清除
        await page.goto(`${base}/reels/#/`)
        await page.locator('.v-card').first().waitFor()
        await checkNoOverflow('发现页 390px')

        await page.getByTestId('cat-chip-sports').click()
        await page.waitForFunction(() => document.querySelector('[data-testid="cat-chip-sports"]')?.getAttribute('aria-pressed') === 'true')
        await page.getByTestId('dur-chip-short').click()
        await page.waitForFunction(() => document.querySelector('[data-testid="dur-chip-short"]')?.getAttribute('aria-pressed') === 'true')
        await page.locator('.active-chips').waitFor()
        await checkNoOverflow('发现页筛选后 390px')

        await page.locator('.af-reset').click()
        await page.waitForFunction(() => document.querySelector('[data-testid="cat-chip-all"]')?.getAttribute('aria-pressed') === 'true')

        // 2. 播放页快捷快进/快退与播放偏好记忆（倍速、单集循环、自动连播）
        await page.goto(`${base}/reels/#/watch/1?fromStart=1`)
        const video = page.locator('.watch-video')
        await page.waitForFunction(() => (document.querySelector('.watch-video')?.duration || 0) > 2)
        await video.evaluate((v) => {
          v.pause()
          v.currentTime = 0
        })

        // 快捷 +10s / -10s 按钮控制
        await page.getByTestId('seek-fwd-10').click()
        const afterFwd = await video.evaluate((v) => v.currentTime)
        assert.ok(afterFwd > 0.5, `快进后进度应大于 0.5s，实际 ${afterFwd}`)
        await page.getByTestId('seek-back-10').click()
        const afterBack = await video.evaluate((v) => v.currentTime)
        assert.ok(afterBack < 0.5, `快退后应回到开头附近，实际 ${afterBack}`)

        // 设置倍速 1.5x、单集循环、快捷键 A 关闭自动连播，刷新后校验全部持久化
        await page.locator('.speed-picker .c-speed').click()
        await page.getByRole('menuitemradio', { name: '1.5x' }).click()
        await page.keyboard.press('r')
        await page.keyboard.press('a')

        const autoToggle = page.getByTestId('autonext-toggle')
        assert.equal(await autoToggle.getAttribute('aria-checked'), 'false')
        assert.equal(await page.locator('.play-next input').isChecked(), false)

        await page.reload()
        await page.waitForFunction(() => {
          const v = document.querySelector('.watch-video')
          return (v?.duration || 0) > 2 && v.playbackRate === 1.5
        })
        await video.evaluate((v) => v.pause())

        assert.equal(await page.locator('.speed-picker .c-speed').innerText(), '1.5x')
        assert.equal(await page.getByTestId('autonext-toggle').getAttribute('aria-checked'), 'false')
        assert.equal(await page.locator('.play-next input').isChecked(), false)
        assert.equal(await page.locator('button[title="循环播放 (R)"]').getAttribute('aria-pressed'), 'true')

        // 一键恢复默认偏好
        await page.getByTestId('prefs-reset').click()
        assert.equal(await video.evaluate((v) => v.playbackRate), 1)
        assert.equal(await page.getByTestId('autonext-toggle').getAttribute('aria-checked'), 'true')
        assert.equal(await page.locator('button[title="循环播放 (R)"]').getAttribute('aria-pressed'), 'false')

        // 3. 播完触发可取消倒计时 + 输出 390px 截图 video-ux-390.jpg
        await video.evaluate((v) => {
          v.pause()
          v.dispatchEvent(new Event('ended'))
        })
        const upnext = page.getByTestId('upnext-overlay')
        await upnext.waitFor()
        await checkNoOverflow('播放页倒计时 390px')
        item.shot = 'video-ux-390.jpg'
        await page.screenshot({ path: `${dir}/${item.shot}`, quality: 88, animations: 'disabled' })

        // 取消倒计时：关闭浮层且停留在当前视频，不破坏自动连播开关
        await page.getByTestId('upnext-cancel').click()
        await upnext.waitFor({ state: 'hidden' })
        assert.ok(page.url().includes('/watch/1'))
        assert.equal(await page.getByTestId('autonext-toggle').getAttribute('aria-checked'), 'true')

        // 4. 验证与睡眠定时无冲突：播完本集停止优先于自动连播
        await page.locator('.sleep-trigger').click()
        await page.getByRole('menuitemradio', { name: '播完本集停止' }).click()
        await video.evaluate((v) => {
          v.pause()
          v.dispatchEvent(new Event('ended'))
        })
        await page.locator('.sleep-overlay').waitFor()
        assert.equal(await upnext.count(), 0)
        await page.locator('.sleep-overlay').getByText('继续播放').click()
        await video.evaluate((v) => v.pause())

        // 5. 本地存储异常回退：QuotaExceededError 时仍可在当前会话切换，并给出清晰提示
        await page.evaluate(() => {
          const rawSet = Storage.prototype.setItem
          window.__reelsOrigSetItem = rawSet
          Storage.prototype.setItem = function (k, v) {
            if (k === 'reels_watch_prefs_v1' || k === 'reels_auto_next') {
              throw new DOMException('QuotaExceeded', 'QuotaExceededError')
            }
            return rawSet.call(this, k, v)
          }
        })
        try {
          await page.getByTestId('autonext-toggle').click()
          assert.equal(await page.getByTestId('autonext-toggle').getAttribute('aria-checked'), 'false')
          await page.getByTestId('prefs-fallback-note').waitFor()
        } finally {
          await page.evaluate(() => {
            if (window.__reelsOrigSetItem) {
              Storage.prototype.setItem = window.__reelsOrigSetItem
              delete window.__reelsOrigSetItem
            }
          })
        }

        // 6. 校验 768px / 1440px 无横向溢出
        for (const width of [768, 1440]) {
          await page.setViewportSize({ width, height: 900 })
          await checkNoOverflow(`播放页 ${width}px`)
        }
        return '发现筛选、偏好记忆、可取消倒计时、睡眠定时互斥与存储回退全部通过'
      },
      { page }
    )
  } finally {
    await ctx.close()
  }
}
