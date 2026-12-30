<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { CAT_LABELS, STUDIO_STATUS_LABELS, type StudioStatus } from '../api/client'
import {
  studioApi,
  type CreatorAnalyticsResponse,
  type CreatorVideoMetric
} from '../api/studioApi'
import CoverImage from './CoverImage.vue'
import ReelIcon from './ReelIcon.vue'
import { notify } from '../stores/session'

const days = ref<7 | 14 | 30>(14)
const chartMetric = ref<'effectiveWatchSec' | 'watchSessions' | 'engage'>('effectiveWatchSec')
const sortBy = ref<'views' | 'watch' | 'completion' | 'likes'>('views')
const loading = ref(true)
const errorMsg = ref('')
const data = ref<CreatorAnalyticsResponse | null>(null)
const hoveredDate = ref('')

async function loadAnalytics() {
  loading.value = true
  errorMsg.value = ''
  try {
    data.value = await studioApi.getAnalytics(days.value)
  } catch (e: any) {
    errorMsg.value = e.message || '加载创作者数据分析失败'
    notify(errorMsg.value, 'error')
  } finally {
    loading.value = false
  }
}

const summary = computed(() => data.value?.summary || null)
const daily = computed(() => data.value?.daily || [])

const chartBars = computed(() => {
  const rows = daily.value.map((d) => {
    const val =
      chartMetric.value === 'effectiveWatchSec'
        ? d.effectiveWatchSec
        : chartMetric.value === 'watchSessions'
          ? d.watchSessions
          : d.likes + d.comments
    return {
      ...d,
      val,
      shortDate: d.date.slice(5)
    }
  })
  const max = Math.max(1, ...rows.map((r) => r.val))
  const hasAny = rows.some((r) => r.val > 0)
  return {
    hasAny,
    max,
    rows: rows.map((r) => ({
      ...r,
      heightPct: r.val > 0 ? Math.max(8, Math.round((r.val / max) * 100)) : 2
    }))
  }
})

const activeDayDetail = computed(() => {
  if (!hoveredDate.value) return null
  return daily.value.find((d) => d.date === hoveredDate.value) || null
})

const sortedVideos = computed<CreatorVideoMetric[]>(() => {
  const list = data.value?.videos || []
  return [...list].sort((a, b) => {
    if (sortBy.value === 'watch') return b.effectiveWatchSec - a.effectiveWatchSec || b.viewCount - a.viewCount
    if (sortBy.value === 'completion') return b.completionRate - a.completionRate || b.trackedViewers - a.trackedViewers
    if (sortBy.value === 'likes') return b.likeCount - a.likeCount || b.viewCount - a.viewCount
    return b.viewCount - a.viewCount || b.effectiveWatchSec - a.effectiveWatchSec
  })
})

function formatWatchDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec || 0))
  if (sec < 60) return `${sec} 秒`
  const mins = Math.floor(sec / 60)
  const rem = sec % 60
  if (mins < 60) return rem > 0 ? `${mins} 分 ${rem} 秒` : `${mins} 分钟`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hrs} 小时 ${remMins} 分` : `${hrs} 小时`
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function statusClass(st: string): string {
  return `st-${(st || 'pending').toLowerCase()}`
}

function statusLabel(st: string): string {
  return STUDIO_STATUS_LABELS[st as StudioStatus] || st
}

watch(days, () => {
  loadAnalytics()
})

onMounted(() => {
  loadAnalytics()
})
</script>

<template>
  <section class="analytics-wrap">
    <div class="an-head">
      <div>
        <h2>作品表现与有效观看分析</h2>
        <p>累计数据按账号和作品去重计算有效观看，快进跳过的时间不计入。下方趋势按最近访问日和进度更新日归集，重复观看可能改变历史分布。</p>
      </div>
      <div class="an-controls">
        <div class="range-pills" role="group" aria-label="统计周期">
          <button
            v-for="d in ([7, 14, 30] as const)"
            :key="d"
            type="button"
            :class="['r-pill', { active: days === d }]"
            @click="days = d"
          >
            近 {{ d }} 天
          </button>
        </div>
        <button type="button" class="btn btn-glass btn-sm" :disabled="loading" @click="loadAnalytics">
          <ReelIcon name="refresh" :size="13" />
          <span>刷新</span>
        </button>
      </div>
    </div>

    <div v-if="loading && !summary" class="an-state">正在统计创作者真实观看数据…</div>

    <div v-else-if="errorMsg && !summary" class="an-state">
      <ReelIcon name="alert" :size="24" />
      <p>{{ errorMsg }}</p>
      <button type="button" class="btn btn-rose btn-sm" @click="loadAnalytics">重试</button>
    </div>

    <template v-else-if="summary">
      <!-- Summary KPI Strip -->
      <div class="an-kpi-grid">
        <article class="an-kpi">
          <span class="ak-label">累计播放次数</span>
          <strong class="ak-val">{{ summary.totalViews }}</strong>
          <span class="ak-sub">独立有效观众 {{ summary.uniqueAudience }} 人</span>
        </article>
        <article class="an-kpi">
          <span class="ak-label">有效观看总时长</span>
          <strong class="ak-val cyan">{{ formatWatchDuration(summary.totalEffectiveWatchSec) }}</strong>
          <span class="ak-sub">每条记录平均 {{ summary.avgWatchSec }} 秒</span>
        </article>
        <article class="an-kpi">
          <span class="ak-label">整体完播率</span>
          <strong class="ak-val mint">{{ summary.completionRate }}%</strong>
          <span class="ak-sub">平均观看占比 {{ summary.avgWatchRatio }}%（观看 ≥85% 计完播）</span>
        </article>
        <article class="an-kpi">
          <span class="ak-label">频道粉丝与互动</span>
          <strong class="ak-val rose">{{ summary.subscriberCount }} 订阅</strong>
          <span class="ak-sub">
            {{ summary.totalLikes }} 赞 · {{ summary.totalBookmarks }} 藏 · {{ summary.totalComments }} 评
          </span>
        </article>
      </div>

      <!-- Daily Activity Chart -->
      <div class="chart-card">
        <div class="chart-head">
          <div>
            <h3>近 {{ summary.rangeDays }} 天观看与互动趋势</h3>
            <span class="chart-hint" v-if="activeDayDetail">
              {{ activeDayDetail.date }}：有效观看 {{ formatWatchDuration(activeDayDetail.effectiveWatchSec) }} ·
              访问记录 {{ activeDayDetail.watchSessions }} · 点赞 {{ activeDayDetail.likes }} · 评论 {{ activeDayDetail.comments }}
            </span>
            <span class="chart-hint" v-else>悬停或点击日期柱条查看当日明细</span>
          </div>
          <div class="metric-tabs">
            <button
              type="button"
              :class="['m-tab', { active: chartMetric === 'effectiveWatchSec' }]"
              @click="chartMetric = 'effectiveWatchSec'"
            >
              有效时长
            </button>
            <button
              type="button"
              :class="['m-tab', { active: chartMetric === 'watchSessions' }]"
              @click="chartMetric = 'watchSessions'"
            >
              访问记录
            </button>
            <button
              type="button"
              :class="['m-tab', { active: chartMetric === 'engage' }]"
              @click="chartMetric = 'engage'"
            >
              赞评互动
            </button>
          </div>
        </div>

        <div v-if="!chartBars.hasAny" class="chart-empty">
          近 {{ summary.rangeDays }} 天内暂无已记录的观看或互动，作品公开并产生有效播放后将自动更新趋势图。
        </div>

        <div v-else class="bar-stage" :style="{ '--cols': chartBars.rows.length }">
          <button
            v-for="row in chartBars.rows"
            :key="row.date"
            type="button"
            :class="['bar-col', { active: hoveredDate === row.date }]"
            @mouseenter="hoveredDate = row.date"
            @focus="hoveredDate = row.date"
            @click="hoveredDate = row.date"
          >
            <span class="bar-val">{{ row.val > 0 ? row.val : '' }}</span>
            <span class="bar-track">
              <span class="bar-fill" :style="{ height: row.heightPct + '%' }"></span>
            </span>
            <span class="bar-day">{{ row.shortDate }}</span>
          </button>
        </div>
      </div>

      <!-- Per-Video Performance Breakdown -->
      <div class="table-card">
        <div class="table-head">
          <h3>单条作品表现明细 ({{ sortedVideos.length }})</h3>
          <select v-model="sortBy" aria-label="明细排序" class="an-select">
            <option value="views">按播放量排序</option>
            <option value="watch">按有效观看时长排序</option>
            <option value="completion">按完播率排序</option>
            <option value="likes">按点赞数排序</option>
          </select>
        </div>

        <div v-if="sortedVideos.length === 0" class="chart-empty">
          暂无投稿作品数据，上传并发布原创视频后即可查看每条作品的播放与完播分析。
        </div>

        <div v-else class="metric-list">
          <article v-for="v in sortedVideos" :key="v.id" class="metric-row">
            <div class="mr-main">
              <div class="mr-thumb">
                <CoverImage :src="v.posterUrl" :alt="v.title" />
                <span class="mr-dur">{{ formatClock(v.durationSec) }}</span>
              </div>
              <div class="mr-copy">
                <div class="mr-badges">
                  <span :class="['st-badge', statusClass(v.status)]">{{ statusLabel(v.status) }}</span>
                  <span class="mr-cat">{{ CAT_LABELS[v.category] || v.category }}</span>
                  <span class="mr-ver">v{{ v.version }}</span>
                </div>
                <router-link v-if="v.status === 'PUBLIC'" :to="`/watch/${v.id}`" class="mr-title">
                  {{ v.title }}
                </router-link>
                <div v-else class="mr-title">{{ v.title }}</div>
                <div class="mr-sub">
                  {{ v.likeCount }} 赞 · {{ v.bookmarkCount }} 藏 · {{ v.commentCount }} 评 · {{ v.watchLaterCount }} 稍后看
                </div>
              </div>
            </div>

            <div class="mr-stats">
              <div class="stat-cell">
                <span>播放量</span>
                <strong>{{ v.viewCount }}</strong>
                <small>{{ v.trackedViewers }} 人有效观看</small>
              </div>
              <div class="stat-cell">
                <span>有效观看时长</span>
                <strong>{{ formatWatchDuration(v.effectiveWatchSec) }}</strong>
                <small>人均 {{ v.avgWatchSec }} 秒</small>
              </div>
              <div class="stat-cell completion-cell">
                <span>完播率</span>
                <strong>{{ v.completionRate }}%</strong>
                <div class="comp-bar" :title="`平均观看占比 ${v.avgWatchRatio}%`">
                  <span :style="{ width: Math.min(100, v.completionRate) + '%' }"></span>
                </div>
                <small>均播 {{ v.avgWatchRatio }}%</small>
              </div>
            </div>
          </article>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.analytics-wrap {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.an-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 14px;
  flex-wrap: wrap;
}
.an-head h2 {
  font-size: 18px;
  font-weight: 800;
}
.an-head p {
  font-size: 13px;
  color: var(--text-3);
  margin-top: 4px;
}
.an-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.range-pills {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: var(--panel);
  border: 1px solid var(--border);
}
.r-pill {
  padding: 5px 12px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.r-pill.active {
  background: var(--rose);
  color: #fff;
}

.an-state {
  padding: 48px 20px;
  border-radius: 16px;
  background: var(--panel);
  border: 1px solid var(--border);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-2);
}

.an-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.an-kpi {
  padding: 16px 18px;
  border-radius: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ak-label {
  font-size: 12.5px;
  color: var(--text-3);
}
.ak-val {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.2;
  color: #fff;
  font-variant-numeric: tabular-nums;
}
.ak-val.cyan {
  color: var(--cyan);
}
.ak-val.mint {
  color: #34d399;
}
.ak-val.rose {
  color: #ff8896;
}
.ak-sub {
  font-size: 11.5px;
  color: var(--text-2);
}

.chart-card,
.table-card {
  padding: 18px 20px;
  border-radius: 16px;
  background: var(--panel);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.chart-head,
.table-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.chart-head h3,
.table-head h3 {
  font-size: 15.5px;
  font-weight: 700;
}
.chart-hint {
  display: block;
  font-size: 12px;
  color: var(--text-3);
  margin-top: 3px;
}
.metric-tabs {
  display: inline-flex;
  gap: 6px;
}
.m-tab {
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.m-tab.active {
  background: rgba(250, 64, 89, 0.16);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}
.chart-empty {
  padding: 36px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
  background: rgba(255, 255, 255, 0.02);
  border-radius: 12px;
  border: 1px dashed var(--border);
}

.bar-stage {
  display: grid;
  grid-template-columns: repeat(var(--cols, 14), minmax(0, 1fr));
  gap: 6px;
  align-items: end;
  min-height: 176px;
  padding-top: 8px;
  overflow-x: auto;
}
.bar-col {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 24px;
  padding: 4px 2px;
  border-radius: 8px;
}
.bar-col:hover,
.bar-col.active {
  background: rgba(255, 255, 255, 0.05);
}
.bar-val {
  font-size: 10.5px;
  color: var(--text-2);
  height: 14px;
  font-variant-numeric: tabular-nums;
}
.bar-track {
  width: 100%;
  max-width: 26px;
  height: 112px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.05);
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}
.bar-fill {
  width: 100%;
  border-radius: 6px 6px 2px 2px;
  background: linear-gradient(180deg, #ff6b81 0%, #fa4059 100%);
  transition: height 0.25s ease;
}
.bar-col.active .bar-fill {
  background: linear-gradient(180deg, #5eead4 0%, #14b8a6 100%);
}
.bar-day {
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.an-select {
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #121319;
  color: #e4e4e7;
  font-size: 12.5px;
}

.metric-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.metric-row {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 16px;
  padding: 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid var(--border);
  align-items: center;
}
.mr-main {
  display: grid;
  grid-template-columns: 128px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}
.mr-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
}
.mr-dur {
  position: absolute;
  right: 5px;
  bottom: 5px;
  z-index: 2;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(8, 9, 12, 0.84);
  font-size: 10.5px;
  font-weight: 700;
}
.mr-copy {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.mr-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.mr-cat,
.mr-ver {
  font-size: 11px;
  color: var(--text-3);
}
.mr-title {
  font-size: 14.5px;
  font-weight: 700;
  color: #fff;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  overflow: hidden;
}
a.mr-title:hover {
  color: #ff8896;
}
.mr-sub {
  font-size: 12px;
  color: var(--text-3);
}

.mr-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.stat-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.stat-cell span {
  font-size: 11px;
  color: var(--text-3);
}
.stat-cell strong {
  font-size: 15px;
  font-weight: 800;
  color: #fff;
  font-variant-numeric: tabular-nums;
}
.stat-cell small {
  font-size: 11px;
  color: var(--text-2);
}
.comp-bar {
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}
.comp-bar span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--cyan), #34d399);
}

@media (max-width: 1080px) {
  .an-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .metric-row {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .an-kpi-grid {
    grid-template-columns: 1fr;
  }
  .mr-main {
    grid-template-columns: 96px minmax(0, 1fr);
  }
  .mr-stats {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }
}
</style>
