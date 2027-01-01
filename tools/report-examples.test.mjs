import assert from 'node:assert/strict'
import test from 'node:test'
import { reportExamples } from '../ads/frontend/src/reportExamples.ts'

const now = new Date(2026, 0, 5, 1, 20)
const rows = reportExamples(30, '', '', now)
test('示例报表跨年连续，且不修改调用方日期', () => {
  assert.equal(rows.length, 360)
  assert.equal(new Set(rows.map(row => row.day)).size, 30)
  assert.equal(rows[0].day, '2025-12-07')
  assert.equal(rows.at(-1).day, '2026-01-05')
  assert.equal(now.getDate(), 5)
  assert.deepEqual(reportExamples(365, '', '', now), rows)
})
test('广告位、日期和计划可以单独筛选，发布商不能看到别站示例', () => {
  for (const site of ['news', 'reels']) {
    const group = reportExamples(30, site, '', now)
    assert.deepEqual(group, rows.filter(row => row.site === site))
    for (const days of [1, 7, 14, 30]) {
      for (const campaign of [1, 2, 3, 4]) {
        assert.deepEqual(reportExamples(days, site, String(campaign), now),
          rows.slice(-days*12).filter(row => row.site === site && row.campaign === campaign))
      }
    }
  }
  assert.deepEqual(reportExamples(30, 'other', '', now), [])
  assert.deepEqual(reportExamples(30, '', '17', now), [])
})
test('所有示例逐条核对请求、曝光、点击和模拟计费', () => {
  for (const r of rows) {
    assert(r.requests >= r.filled && r.filled >= r.displays && r.displays >= r.views)
    assert(r.views >= r.clicks && r.clicks >= 0)
    assert.equal(r.amount, r.campaign <= 2 ? r.clicks*500000 : r.views*10000)
    assert.equal(r.amount, r.income + r.fee)
    assert.equal(r.amount, r.fee*5)
    assert(Number.isSafeInteger(r.income))
  }
})
