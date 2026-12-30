<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CAT_LABELS,
  STUDIO_STATUS_LABELS,
  reelsApi,
  type StudioStatus
} from '../api/client'
import {
  studioApi,
  type ReviewStatsResponse,
  type StudioAppeal,
  type StudioWorkItem,
  type VideoReport
} from '../api/studioApi'
import ModerationLogModal from '../components/ModerationLogModal.vue'
import ReelIcon from '../components/ReelIcon.vue'
import { notify, reelsSession } from '../stores/session'

type ReviewSection = 'queue' | 'reports' | 'appeals'

const section = ref<ReviewSection>('queue')
const loading = ref(true)

// 1. 投稿审核队列
const items = ref<StudioWorkItem[]>([])
const queueFilter = ref<'PENDING' | 'ALL' | StudioStatus>('PENDING')
const searchKw = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const selectedId = ref<number | null>(null)

function clearQueueSearch() {
  searchKw.value = ''
  searchInput.value?.focus()
}
const reasonInput = ref('')
const submitting = ref(false)
const conflictNotice = ref('')

// 批量审批
const checkedIds = ref<number[]>([])
const batchReason = ref('')
const batchBusy = ref(false)

// 2. 观众举报处理
const reports = ref<VideoReport[]>([])
const reportFilter = ref<'OPEN' | 'ACTIONED' | 'DISMISSED' | 'ALL'>('OPEN')
const selectedReportId = ref<number | null>(null)
const reportNote = ref('')
const reportBusy = ref(false)

// 3. 创作者申诉处理
const appeals = ref<StudioAppeal[]>([])
const appealFilter = ref<'OPEN' | 'UPHELD' | 'REJECTED' | 'ALL'>('OPEN')
const selectedAppealId = ref<number | null>(null)
const appealReply = ref('')
const appealBusy = ref(false)

// 审计日志弹窗
const logTarget = ref<{ id: number; title: string } | null>(null)
const reviewStats = ref<ReviewStatsResponse | null>(null)
const reviewVideoEl = ref<HTMLVideoElement | null>(null)
const reviewSpeed = ref<number>(1)
const reviewSpeedOptions = [1, 1.5, 2]

function setReviewSpeed(rate: number) {
  reviewSpeed.value = rate
  if (reviewVideoEl.value) reviewVideoEl.value.playbackRate = rate
}

function onReviewVideoMeta() {
  if (reviewVideoEl.value) reviewVideoEl.value.playbackRate = reviewSpeed.value
}

function onReviewKeyDown(e: KeyboardEvent) {
  if (!isAdmin.value || section.value !== 'queue' || logTarget.value) return
  if (e.ctrlKey || e.altKey || e.metaKey || reelsSession.authOpen) return
  if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable],button,a')) return
  const list = filteredQueue.value
  if (list.length === 0) return
  const key = e.key.toLowerCase()
  if (key === 'j' || key === 'k') {
    const idx = Math.max(0, list.findIndex((i) => i.id === selectedItem.value?.id))
    const nextIdx = key === 'j' ? Math.min(list.length - 1, idx + 1) : Math.max(0, idx - 1)
    if (nextIdx !== idx) {
      selectItem(list[nextIdx])
      e.preventDefault()
    }
    return
  }
  if (key === ' ' && reviewVideoEl.value) {
    if (reviewVideoEl.value.paused) reviewVideoEl.value.play().catch(() => {})
    else reviewVideoEl.value.pause()
    e.preventDefault()
  }
}

const isAdmin = computed(() => reelsSession.me.role === 'ADMIN')

const presetReasons = [
  '封面清晰度或画面观感不达标，请更换封面',
  '内容主题与所选分区不符，请调整分区后重提',
  '视频存在未授权素材或版权风险',
  '画面异常、黑屏或音画不同步'
]

const queueFilters: Array<{ key: 'PENDING' | 'ALL' | StudioStatus; label: string }> = [
  { key: 'PENDING', label: '待审核' },
  { key: 'PUBLIC', label: '已公开' },
  { key: 'REJECTED', label: '已驳回' },
  { key: 'OFFLINE', label: '已下架' },
  { key: 'ALL', label: '全部稿件' }
]

const filteredQueue = computed(() => {
  const kw = searchKw.value.trim().toLowerCase()
  return items.value.filter((it) => {
    if (queueFilter.value !== 'ALL' && it.status !== queueFilter.value) return false
    if (kw && !it.title.toLowerCase().includes(kw) && !(it.creatorName || '').toLowerCase().includes(kw)) return false
    return true
  })
})

const selectedItem = computed<StudioWorkItem | null>(() => {
  if (filteredQueue.value.length === 0) return null
  const found = filteredQueue.value.find((it) => it.id === selectedId.value)
  return found || filteredQueue.value[0]
})

const checkedWorks = computed(() => {
  const set = new Set(checkedIds.value)
  return filteredQueue.value.filter((it) => set.has(it.id))
})

const filteredReports = computed(() => {
  if (reportFilter.value === 'ALL') return reports.value
  return reports.value.filter((r) => r.status === reportFilter.value)
})

const selectedReport = computed<VideoReport | null>(() => {
  if (filteredReports.value.length === 0) return null
  const found = filteredReports.value.find((r) => r.id === selectedReportId.value)
  return found || filteredReports.value[0]
})

const filteredAppeals = computed(() => {
  if (appealFilter.value === 'ALL') return appeals.value
  return appeals.value.filter((a) => a.status === appealFilter.value)
})

const selectedAppeal = computed<StudioAppeal | null>(() => {
  if (filteredAppeals.value.length === 0) return null
  const found = filteredAppeals.value.find((a) => a.id === selectedAppealId.value)
  return found || filteredAppeals.value[0]
})

const kpi = computed(() => ({
  pendingWorks: items.value.filter((i) => i.status === 'PENDING').length,
  openReports: reports.value.filter((r) => r.status === 'OPEN').length,
  openAppeals: appeals.value.filter((a) => a.status === 'OPEN').length,
  publicWorks: items.value.filter((i) => i.status === 'PUBLIC').length
}))

function countQueue(st: 'PENDING' | 'ALL' | StudioStatus): number {
  if (st === 'ALL') return items.value.length
  return items.value.filter((it) => it.status === st).length
}

function statusBadgeClass(st: string): string {
  return `st-${(st || 'pending').toLowerCase()}`
}

async function loadAllReviewData() {
  if (!isAdmin.value) {
    items.value = []
    reports.value = []
    appeals.value = []
    loading.value = false
    return
  }
  loading.value = true
  try {
    const [qRes, rRes, aRes, stRes] = await Promise.all([
      studioApi.listWorks('review'),
      studioApi.listReports().catch(() => ({ items: [] as VideoReport[] })),
      studioApi.listAppeals('review').catch(() => ({ items: [] as StudioAppeal[] })),
      studioApi.getReviewStats().catch(() => null)
    ])
    items.value = Array.isArray(qRes.items) ? qRes.items : []
    reports.value = Array.isArray(rRes.items) ? rRes.items : []
    appeals.value = Array.isArray(aRes.items) ? aRes.items : []
    reviewStats.value = stRes

    if (filteredQueue.value.length > 0 && !filteredQueue.value.some((i) => i.id === selectedId.value)) {
      selectedId.value = filteredQueue.value[0].id
    }
    if (filteredReports.value.length > 0 && !filteredReports.value.some((r) => r.id === selectedReportId.value)) {
      selectedReportId.value = filteredReports.value[0].id
    }
    if (filteredAppeals.value.length > 0 && !filteredAppeals.value.some((a) => a.id === selectedAppealId.value)) {
      selectedAppealId.value = filteredAppeals.value[0].id
    }
    const validIds = new Set(items.value.map((i) => i.id))
    checkedIds.value = checkedIds.value.filter((id) => validIds.has(id))
  } catch (e: any) {
    notify(e.message || '加载审核工作台失败', 'error')
  } finally {
    loading.value = false
  }
}

function selectItem(it: StudioWorkItem) {
  selectedId.value = it.id
  reasonInput.value = ''
  conflictNotice.value = ''
}

function toggleCheck(id: number) {
  if (checkedIds.value.includes(id)) {
    checkedIds.value = checkedIds.value.filter((x) => x !== id)
  } else {
    checkedIds.value = [...checkedIds.value, id]
  }
}

function toggleSelectAllQueue() {
  const visibleIds = filteredQueue.value.map((i) => i.id)
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.value.includes(id))
  checkedIds.value = allChecked ? [] : visibleIds
}

async function decide(action: 'approve' | 'reject' | 'offline') {
  const target = selectedItem.value
  if (!target) return
  const trimmedReason = reasonInput.value.trim()
  if ((action === 'reject' || action === 'offline') && !trimmedReason) {
    notify(action === 'reject' ? '驳回稿件必须填写驳回原因' : '强制下架必须填写处理原因', 'error')
    return
  }

  submitting.value = true
  conflictNotice.value = ''
  try {
    await reelsApi.studioDecision({
      id: target.id,
      version: target.version,
      action,
      reason: trimmedReason || (action === 'approve' ? '审核通过，准予公开' : '')
    })
    const msg =
      action === 'approve'
        ? `《${target.title}》已审核通过并公开`
        : action === 'reject'
          ? `《${target.title}》已驳回`
          : `《${target.title}》已强制下架`
    notify(msg, 'success')
    reasonInput.value = ''
    await loadAllReviewData()
  } catch (e: any) {
    if (e.status === 409) {
      conflictNotice.value = '版本冲突（409）：该稿件已被创作者撤回或由其他管理员处理，已自动刷新审核队列。'
      notify('检测到并发冲突，已自动刷新队列', 'error')
      await loadAllReviewData()
    } else {
      notify(e.message || '提交审核结论失败', 'error')
    }
  } finally {
    submitting.value = false
  }
}

async function runBatch(action: 'approve' | 'reject' | 'offline') {
  if (checkedWorks.value.length === 0) return
  const trimmed = batchReason.value.trim()
  if ((action === 'reject' || action === 'offline') && !trimmed) {
    notify('批量驳回或下架必须填写统一原因', 'error')
    return
  }
  batchBusy.value = true
  conflictNotice.value = ''
  try {
    const res = await studioApi.batchDecision({
      action,
      reason: trimmed || (action === 'approve' ? '批量审核通过' : ''),
      items: checkedWorks.value.map((w) => ({ id: w.id, version: w.version }))
    })
    const okCount = res.succeeded?.length || 0
    const badCount = res.conflicts?.length || 0
    if (badCount > 0) {
      conflictNotice.value = `批量执行完成：成功 ${okCount} 条，${badCount} 条因状态/版本冲突跳过（${res.conflicts.map((c) => `#${c.id}:${c.error}`).join('；')}）。`
    }
    notify(`批量处理完成：成功 ${okCount} 条${badCount ? `，跳过 ${badCount} 条` : ''}`, okCount > 0 ? 'success' : 'info')
    checkedIds.value = []
    batchReason.value = ''
    await loadAllReviewData()
  } catch (e: any) {
    notify(e.message || '批量审批失败', 'error')
  } finally {
    batchBusy.value = false
  }
}

async function handleReportAction(action: 'dismiss' | 'offline') {
  const rep = selectedReport.value
  if (!rep) return
  const note = reportNote.value.trim()
  if (!note) {
    notify('请填写举报处置说明', 'error')
    return
  }
  reportBusy.value = true
  try {
    const res = await studioApi.handleReport({
      reportId: rep.id,
      action,
      note
    })
    if (res.seedLimited) {
      notify(res.message || '种子视频不支持下架，已标记为已处置', 'info')
    } else {
      notify(action === 'dismiss' ? '已忽略该条举报' : '已下架视频并办结关联举报', 'success')
    }
    reportNote.value = ''
    await loadAllReviewData()
  } catch (e: any) {
    notify(e.message || '处理举报失败', 'error')
    if (e.status === 409) await loadAllReviewData()
  } finally {
    reportBusy.value = false
  }
}

async function handleAppealDecision(decision: 'uphold_restore' | 'uphold_requeue' | 'reject') {
  const ap = selectedAppeal.value
  if (!ap) return
  const reply = appealReply.value.trim()
  if (!reply) {
    notify('请填写申诉回复意见', 'error')
    return
  }
  appealBusy.value = true
  try {
    await studioApi.resolveAppeal({
      appealId: ap.id,
      decision,
      reply
    })
    const label =
      decision === 'uphold_restore'
        ? '已支持申诉并恢复作品公开'
        : decision === 'uphold_requeue'
          ? '已支持申诉并退回待审队列'
          : '已驳回申诉并维持原判'
    notify(label, 'success')
    appealReply.value = ''
    await loadAllReviewData()
  } catch (e: any) {
    notify(e.message || '处理申诉失败', 'error')
    if (e.status === 409) await loadAllReviewData()
  } finally {
    appealBusy.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onReviewKeyDown)
  if (reelsSession.loaded) loadAllReviewData()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onReviewKeyDown)
})

watch(
  () => [reelsSession.loaded, reelsSession.me.id, reelsSession.me.role],
  ([loaded]) => {
    if (loaded) loadAllReviewData()
  }
)
</script>

<template>
  <div class="review-page">
    <!-- Top Header -->
    <header class="rev-hero">
      <div>
        <span class="hero-kicker">REELSHUB MODERATION CONSOLE</span>
        <h1>内容审核台</h1>
        <p>查看待审作品、处理观众举报，复核创作者申诉。</p>
      </div>
      <button v-if="isAdmin" type="button" class="btn btn-glass" @click="loadAllReviewData">
        <ReelIcon name="refresh" :size="14" />
        <span>刷新全部队列</span>
      </button>
    </header>

    <!-- Guest or Non-Admin Guard -->
    <div v-if="reelsSession.loaded && reelsSession.me.id <= 0" class="state-box">
      <div class="state-ico"><ReelIcon name="lock" :size="28" /></div>
      <h2>请使用审核管理员账号登录</h2>
      <p>内容审核台仅对光年视界 ADMIN 角色开放。</p>
      <button type="button" class="btn btn-rose" @click="reelsSession.authOpen = true">立即登录</button>
    </div>

    <div v-else-if="reelsSession.loaded && !isAdmin" class="state-box">
      <div class="state-ico"><ReelIcon name="shield" :size="28" /></div>
      <h2>无权限访问内容审核台</h2>
      <p>当前账号（{{ reelsSession.me.username }}）不是审核管理员角色，如需上传作品请前往创作者工作台。</p>
      <router-link to="/studio" class="btn btn-rose">前往创作中心</router-link>
    </div>

    <template v-else>
      <!-- Governance KPI Bar -->
      <section class="kpi-grid" aria-label="审核待办概览">
        <button type="button" :class="['kpi-card', { active: section === 'queue' }]" @click="section = 'queue'">
          <span class="kpi-label">待审投稿</span>
          <strong class="kpi-val amber">{{ kpi.pendingWorks }}</strong>
          <span class="kpi-sub">
            已公开 {{ kpi.publicWorks }} 条<template v-if="reviewStats"> · 今日已审 {{ reviewStats.reviewedToday }}</template>
          </span>
        </button>
        <button type="button" :class="['kpi-card', { active: section === 'reports' }]" @click="section = 'reports'">
          <span class="kpi-label">待处理举报</span>
          <strong class="kpi-val rose">{{ kpi.openReports }}</strong>
          <span class="kpi-sub">共 {{ reports.length }} 条举报记录</span>
        </button>
        <button type="button" :class="['kpi-card', { active: section === 'appeals' }]" @click="section = 'appeals'">
          <span class="kpi-label">待复核申诉</span>
          <strong class="kpi-val cyan">{{ kpi.openAppeals }}</strong>
          <span class="kpi-sub">共 {{ appeals.length }} 条申诉记录</span>
        </button>
      </section>

      <!-- Section Tabs -->
      <nav class="sec-tabs" aria-label="治理模块切换">
        <button type="button" :class="['tab-btn', { active: section === 'queue' }]" @click="section = 'queue'">
          <ReelIcon name="check-circle" :size="15" />
          <span>投稿审核</span>
          <em class="tab-badge">{{ kpi.pendingWorks }}</em>
        </button>
        <button type="button" :class="['tab-btn', { active: section === 'reports' }]" @click="section = 'reports'">
          <ReelIcon name="alert" :size="15" />
          <span>观众举报</span>
          <em class="tab-badge">{{ kpi.openReports }}</em>
        </button>
        <button type="button" :class="['tab-btn', { active: section === 'appeals' }]" @click="section = 'appeals'">
          <ReelIcon name="shield" :size="15" />
          <span>创作申诉</span>
          <em class="tab-badge">{{ kpi.openAppeals }}</em>
        </button>
      </nav>

      <!-- SECTION 1: Submission Moderation Queue (Preserves .q-item, .detail-pane video, 通过并公开) -->
      <template v-if="section === 'queue'">
        <div class="toolbar-row">
          <div class="filter-bar">
            <button
              v-for="f in queueFilters"
              :key="f.key"
              type="button"
              :class="['f-pill', { active: queueFilter === f.key }]"
              @click="queueFilter = f.key; checkedIds = []"
            >
              <span>{{ f.label }}</span>
              <small>{{ countQueue(f.key) }}</small>
            </button>
          </div>
          <div class="toolbar-right">
            <div class="mini-search">
              <ReelIcon name="search" :size="14" />
              <input
                ref="searchInput"
                v-model="searchKw"
                type="search"
                placeholder="筛选标题或创作者…"
                aria-label="搜索稿件"
                @keydown.esc="clearQueueSearch"
              />
              <button
                v-if="searchKw"
                type="button"
                class="search-clear"
                aria-label="清空搜索"
                @click="clearQueueSearch"
              >
                <ReelIcon name="close" :size="12" />
              </button>
            </div>
            <button
              v-if="filteredQueue.length > 0"
              type="button"
              class="btn btn-glass btn-sm"
              @click="toggleSelectAllQueue"
            >
              {{ checkedWorks.length === filteredQueue.length && filteredQueue.length > 0 ? '取消全选' : '全选当前列表' }}
            </button>
          </div>
        </div>

        <!-- Batch Action Bar -->
        <div v-if="checkedWorks.length > 0" class="batch-bar">
          <div class="batch-info">
            <strong>已勾选 {{ checkedWorks.length }} 条稿件</strong>
            <span>（支持按乐观锁版本逐条校验，跳过冲突项）</span>
          </div>
          <div class="batch-controls">
            <input
              v-model="batchReason"
              class="input batch-input"
              placeholder="批量处理理由（批量驳回或下架必填）…"
            />
            <button type="button" class="btn btn-mint btn-sm" :disabled="batchBusy" @click="runBatch('approve')">
              批量通过
            </button>
            <button type="button" class="btn btn-rose btn-sm" :disabled="batchBusy" @click="runBatch('reject')">
              批量驳回
            </button>
            <button type="button" class="btn btn-danger btn-sm" :disabled="batchBusy" @click="runBatch('offline')">
              批量下架
            </button>
          </div>
        </div>

        <div v-if="conflictNotice" class="conflict-bar">
          <ReelIcon name="alert" :size="16" />
          <span>{{ conflictNotice }}</span>
        </div>

        <div v-if="loading" class="state-box">正在加载审核队列…</div>

        <div v-else-if="filteredQueue.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="check-circle" :size="26" /></div>
          <h3>当前队列已清空</h3>
          <p>暂无「{{ queueFilters.find((f) => f.key === queueFilter)?.label }}」状态的创作者稿件。</p>
        </div>

        <div v-else class="workbench">
          <!-- Left Queue List -->
          <aside class="queue-list" aria-label="审核队列">
            <div
              v-for="item in filteredQueue"
              :key="item.id"
              :class="['q-item', { active: selectedItem?.id === item.id }]"
              role="button"
              tabindex="0"
              @click="selectItem(item)"
              @keydown.enter="selectItem(item)"
            >
              <label class="q-check" @click.stop>
                <input
                  type="checkbox"
                  :checked="checkedIds.includes(item.id)"
                  :aria-label="`勾选 ${item.title}`"
                  @change="toggleCheck(item.id)"
                />
              </label>
              <img :src="item.posterUrl" :alt="item.title" class="q-thumb" />
              <div class="q-meta">
                <div class="q-top">
                  <span :class="['st-badge', statusBadgeClass(item.status)]">
                    {{ STUDIO_STATUS_LABELS[item.status] || item.status }}
                  </span>
                  <span class="q-ver">v{{ item.version }}</span>
                </div>
                <div class="q-title">{{ item.title }}</div>
                <div class="q-sub">
                  <span>{{ item.creatorName }} · {{ CAT_LABELS[item.category] || item.category }}</span>
                  <span v-if="item.hasCaption" class="cc-mini">CC</span>
                  <span v-if="item.openReportCount && item.openReportCount > 0" class="rep-mini">举报 {{ item.openReportCount }}</span>
                </div>
              </div>
            </div>
          </aside>

          <!-- Right Preview & Decision Workbench -->
          <section v-if="selectedItem" class="detail-pane">
            <div class="preview-toolbar">
              <span class="preview-kbd-hint">快捷键：<kbd>J</kbd>/<kbd>K</kbd> 切换稿件 · <kbd>Space</kbd> 播停</span>
              <div class="rev-speed-bar" role="group" aria-label="审片倍速">
                <span>审片倍速</span>
                <button
                  v-for="sp in reviewSpeedOptions"
                  :key="sp"
                  type="button"
                  :class="['sp-pill', { active: reviewSpeed === sp }]"
                  @click="setReviewSpeed(sp)"
                >
                  {{ sp }}x
                </button>
              </div>
            </div>
            <div class="preview-box">
              <video
                ref="reviewVideoEl"
                :key="`${selectedItem.id}-${selectedItem.version}`"
                :src="selectedItem.videoUrl"
                :poster="selectedItem.posterUrl"
                preload="auto"
                controls
                playsinline
                class="review-video"
                @loadedmetadata="onReviewVideoMeta"
              >
                <track
                  v-if="selectedItem.hasCaption"
                  kind="subtitles"
                  label="中文字幕"
                  srclang="zh"
                  :src="studioApi.captionUrl(selectedItem.id)"
                  default
                />
              </video>
            </div>

            <div class="meta-block">
              <div class="m-badges">
                <span :class="['st-badge', statusBadgeClass(selectedItem.status)]">
                  {{ STUDIO_STATUS_LABELS[selectedItem.status] || selectedItem.status }}
                </span>
                <span class="m-chip">稿件 #{{ selectedItem.id }}</span>
                <span class="m-chip">版本 v{{ selectedItem.version }}</span>
                <span class="m-chip">{{ CAT_LABELS[selectedItem.category] || selectedItem.category }}</span>
                <span class="m-chip">{{ selectedItem.durationSec }} 秒</span>
                <span v-if="selectedItem.hasCaption" class="m-chip cyan">含 WebVTT 字幕</span>
                <button
                  type="button"
                  class="btn btn-glass btn-sm ml-auto"
                  @click="logTarget = { id: selectedItem.id, title: selectedItem.title }"
                >
                  <ReelIcon name="clock" :size="13" />
                  <span>审计日志</span>
                </button>
              </div>

              <h2>{{ selectedItem.title }}</h2>
              <p class="m-desc">{{ selectedItem.description || '创作者未填写简介' }}</p>

              <div class="m-info">
                <span>创作者：<strong>{{ selectedItem.creatorName }}</strong></span>
                <span>投稿时间：{{ selectedItem.createdAt }}</span>
                <span v-if="selectedItem.tags">标签：{{ selectedItem.tags }}</span>
              </div>

              <div v-if="selectedItem.reviewNote" class="prev-note">
                历史审核备注：{{ selectedItem.reviewNote }}
              </div>
            </div>

            <div class="decision-box">
              <div class="preset-row">
                <span class="preset-label">常用理由：</span>
                <button
                  v-for="p in presetReasons"
                  :key="p"
                  type="button"
                  class="preset-chip"
                  @click="reasonInput = p"
                >
                  {{ p }}
                </button>
              </div>

              <label for="rev-reason">审核意见 / 处理原因（驳回或强制下架时必填）</label>
              <textarea
                id="rev-reason"
                v-model="reasonInput"
                class="textarea"
                rows="3"
                placeholder="输入通过说明、驳回修改建议或下架违规原因…"
              ></textarea>

              <div class="dec-actions">
                <button
                  type="button"
                  class="btn btn-mint"
                  :disabled="submitting || selectedItem.status !== 'PENDING'"
                  @click="decide('approve')"
                >
                  <ReelIcon name="check" :size="15" />
                  <span>通过并公开</span>
                </button>
                <button
                  type="button"
                  class="btn btn-rose"
                  :disabled="submitting || selectedItem.status !== 'PENDING'"
                  @click="decide('reject')"
                >
                  <ReelIcon name="close" :size="15" />
                  <span>驳回稿件</span>
                </button>
                <button
                  type="button"
                  class="btn btn-danger"
                  :disabled="submitting || selectedItem.status !== 'PUBLIC'"
                  @click="decide('offline')"
                >
                  <ReelIcon name="alert" :size="15" />
                  <span>强制下架</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </template>

      <!-- SECTION 2: Audience Reports Queue -->
      <template v-else-if="section === 'reports'">
        <div class="filter-bar">
          <button
            v-for="rf in [
              { key: 'OPEN', label: '待处理举报' },
              { key: 'ACTIONED', label: '已处置' },
              { key: 'DISMISSED', label: '已忽略' },
              { key: 'ALL', label: '全部举报' }
            ]"
            :key="rf.key"
            type="button"
            :class="['f-pill', { active: reportFilter === rf.key }]"
            @click="reportFilter = rf.key as any"
          >
            {{ rf.label }}
          </button>
        </div>

        <div v-if="filteredReports.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="check-circle" :size="26" /></div>
          <h3>暂无该状态的观众举报</h3>
          <p>观众在视频播放页提交举报后将实时进入此队列，由管理员核查并决定忽略或下架。</p>
        </div>

        <div v-else class="workbench">
          <aside class="queue-list" aria-label="举报列表">
            <button
              v-for="r in filteredReports"
              :key="r.id"
              type="button"
              :class="['q-item q-btn', { active: selectedReport?.id === r.id }]"
              @click="selectedReportId = r.id; reportNote = ''"
            >
              <img :src="r.posterUrl" :alt="r.title" class="q-thumb" />
              <div class="q-meta">
                <div class="q-top">
                  <span :class="['st-badge', r.status === 'OPEN' ? 'st-rejected' : r.status === 'ACTIONED' ? 'st-public' : 'st-offline']">
                    {{ r.status === 'OPEN' ? '待处理' : r.status === 'ACTIONED' ? '已处置' : '已忽略' }}
                  </span>
                  <span v-if="r.isSeed" class="seed-tag">官方种子</span>
                </div>
                <div class="q-title">{{ r.title }}</div>
                <div class="q-sub">举报人：{{ r.reporterName }} · {{ r.createdAt }}</div>
              </div>
            </button>
          </aside>

          <section v-if="selectedReport" class="detail-pane">
            <div class="preview-box">
              <video
                :key="`rep-${selectedReport.id}`"
                :src="selectedReport.videoUrl"
                :poster="selectedReport.posterUrl"
                controls
                playsinline
                class="review-video"
              ></video>
            </div>

            <div class="meta-block">
              <div class="m-badges">
                <span :class="['st-badge', selectedReport.status === 'OPEN' ? 'st-rejected' : 'st-public']">
                  {{ selectedReport.status === 'OPEN' ? '待处理举报' : selectedReport.status === 'ACTIONED' ? '已处置结案' : '已忽略' }}
                </span>
                <span class="m-chip">举报 #{{ selectedReport.id }}</span>
                <span class="m-chip">视频 #{{ selectedReport.videoId }}</span>
                <span v-if="selectedReport.isSeed" class="m-chip amber">种子演示视频（仅支持标记处理）</span>
                <span v-else class="m-chip">投稿状态：{{ selectedReport.submissionStatus }}</span>
              </div>
              <h2>{{ selectedReport.title }}</h2>
              <div class="report-callout">
                <strong>观众 {{ selectedReport.reporterName }} 举报原因：</strong>
                <p>{{ selectedReport.reason }}</p>
              </div>
              <div v-if="selectedReport.isSeed" class="prev-note">
                说明：官方预置种子演示视频不在投稿表内，暂不支持直接下架，点击「标记处置」将记录处理意见并办结该举报。
              </div>
              <div v-if="selectedReport.note" class="prev-note">
                处理记录：{{ selectedReport.note }}
              </div>
            </div>

            <div v-if="selectedReport.status === 'OPEN'" class="decision-box">
              <label for="rep-note">核查结论与处理说明（必填）</label>
              <textarea
                id="rep-note"
                v-model="reportNote"
                class="textarea"
                rows="3"
                placeholder="填写核实结果、违规条款或忽略原因…"
              ></textarea>
              <div class="dec-actions">
                <button
                  type="button"
                  class="btn btn-glass"
                  :disabled="reportBusy"
                  @click="handleReportAction('dismiss')"
                >
                  核查无异常 · 忽略举报
                </button>
                <button
                  type="button"
                  class="btn btn-rose"
                  :disabled="reportBusy"
                  @click="handleReportAction('offline')"
                >
                  {{ selectedReport.isSeed ? '标记已处置（种子视频不落架）' : '确认违规 · 立即下架并结案' }}
                </button>
              </div>
            </div>
          </section>
        </div>
      </template>

      <!-- SECTION 3: Creator Appeals Queue -->
      <template v-else>
        <div class="filter-bar">
          <button
            v-for="af in [
              { key: 'OPEN', label: '待复核申诉' },
              { key: 'UPHELD', label: '已支持' },
              { key: 'REJECTED', label: '已驳回' },
              { key: 'ALL', label: '全部申诉' }
            ]"
            :key="af.key"
            type="button"
            :class="['f-pill', { active: appealFilter === af.key }]"
            @click="appealFilter = af.key as any"
          >
            {{ af.label }}
          </button>
        </div>

        <div v-if="filteredAppeals.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="shield" :size="26" /></div>
          <h3>暂无该状态的创作者申诉</h3>
          <p>创作者对驳回或下架作品发起申诉后，将在此集中展示以便二次复核。</p>
        </div>

        <div v-else class="workbench">
          <aside class="queue-list" aria-label="申诉列表">
            <button
              v-for="a in filteredAppeals"
              :key="a.id"
              type="button"
              :class="['q-item q-btn', { active: selectedAppeal?.id === a.id }]"
              @click="selectedAppealId = a.id; appealReply = ''"
            >
              <img :src="a.posterUrl" :alt="a.title" class="q-thumb" />
              <div class="q-meta">
                <div class="q-top">
                  <span :class="['st-badge', a.status === 'OPEN' ? 'st-pending' : a.status === 'UPHELD' ? 'st-public' : 'st-rejected']">
                    {{ a.status === 'OPEN' ? '待复核' : a.status === 'UPHELD' ? '已支持' : '已驳回' }}
                  </span>
                  <span class="q-ver">v{{ a.version }}</span>
                </div>
                <div class="q-title">{{ a.title }}</div>
                <div class="q-sub">{{ a.creatorName }} · 原状态 {{ STUDIO_STATUS_LABELS[a.sourceStatus] }}</div>
              </div>
            </button>
          </aside>

          <section v-if="selectedAppeal" class="detail-pane">
            <div class="preview-box">
              <video
                :key="`ap-${selectedAppeal.id}`"
                :src="selectedAppeal.videoUrl"
                :poster="selectedAppeal.posterUrl"
                controls
                playsinline
                class="review-video"
              ></video>
            </div>

            <div class="meta-block">
              <div class="m-badges">
                <span :class="['st-badge', selectedAppeal.status === 'OPEN' ? 'st-pending' : selectedAppeal.status === 'UPHELD' ? 'st-public' : 'st-rejected']">
                  {{ selectedAppeal.status === 'OPEN' ? '待复核申诉' : selectedAppeal.status === 'UPHELD' ? '申诉已支持' : '申诉已驳回' }}
                </span>
                <span class="m-chip">申诉 #{{ selectedAppeal.id }}</span>
                <span class="m-chip">稿件 #{{ selectedAppeal.videoId }} · 当前 v{{ selectedAppeal.currentVersion }}</span>
                <button
                  type="button"
                  class="btn btn-glass btn-sm ml-auto"
                  @click="logTarget = { id: selectedAppeal.videoId, title: selectedAppeal.title }"
                >
                  <ReelIcon name="clock" :size="13" />
                  <span>审计日志</span>
                </button>
              </div>
              <h2>{{ selectedAppeal.title }}</h2>
              <div v-if="selectedAppeal.reviewNote" class="prev-note">
                原驳回/下架备注：{{ selectedAppeal.reviewNote }}
              </div>
              <div class="report-callout cyan">
                <strong>创作者 {{ selectedAppeal.creatorName }} 申诉说明：</strong>
                <p>{{ selectedAppeal.reason }}</p>
              </div>
              <div v-if="selectedAppeal.reply" class="prev-note">
                管理员回复：{{ selectedAppeal.reply }}
              </div>
            </div>

            <div v-if="selectedAppeal.status === 'OPEN'" class="decision-box">
              <label for="ap-reply">申诉复核回复（必填，将同步展示给创作者）</label>
              <textarea
                id="ap-reply"
                v-model="appealReply"
                class="textarea"
                rows="3"
                placeholder="说明复核依据、恢复公开结论或维持原判的详细原因…"
              ></textarea>
              <div class="dec-actions">
                <button
                  type="button"
                  class="btn btn-mint"
                  :disabled="appealBusy"
                  @click="handleAppealDecision('uphold_restore')"
                >
                  支持申诉 · 恢复公开
                </button>
                <button
                  type="button"
                  class="btn btn-outline"
                  :disabled="appealBusy"
                  @click="handleAppealDecision('uphold_requeue')"
                >
                  支持申诉 · 退回待审队列
                </button>
                <button
                  type="button"
                  class="btn btn-rose"
                  :disabled="appealBusy"
                  @click="handleAppealDecision('reject')"
                >
                  驳回申诉 · 维持原判
                </button>
              </div>
            </div>
          </section>
        </div>
      </template>
    </template>

    <!-- Moderation Audit Log Modal -->
    <ModerationLogModal
      :video-id="logTarget?.id || null"
      :video-title="logTarget?.title || ''"
      @close="logTarget = null"
    />
  </div>
</template>

<style scoped>
.review-page {
  max-width: 1400px;
  margin: 0 auto;
  padding: 24px 28px 56px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.rev-hero {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  padding: 20px 24px;
  border-radius: 18px;
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.1) 0%, var(--panel) 54%, var(--panel-2) 100%);
  border: 1px solid var(--border);
}
.hero-kicker {
  display: inline-block;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--rose);
  margin-bottom: 5px;
}
.rev-hero h1 { font-size: 24px; font-weight: 800; }
.rev-hero p { font-size: 13.5px; color: var(--text-2); margin-top: 4px; }

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.kpi-card {
  text-align: left;
  padding: 15px 18px;
  border-radius: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--text);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: border-color 0.16s, background-color 0.16s;
}
.kpi-card:hover { background: var(--panel-2); }
.kpi-card.active { border-color: var(--rose); background: rgba(244, 63, 94, 0.08); }
.kpi-label { font-size: 12px; color: var(--text-3); font-weight: 600; }
.kpi-val { font-size: 26px; font-weight: 800; font-variant-numeric: tabular-nums; }
.kpi-val.amber { color: var(--amber); }
.kpi-val.rose { color: var(--rose); }
.kpi-val.cyan { color: var(--cyan); }
.kpi-sub { font-size: 11.5px; color: var(--text-3); }

.sec-tabs {
  display: flex;
  gap: 8px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
  overflow-x: auto;
}
.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 15px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.tab-btn.active { background: var(--panel-2); border-color: var(--border-strong); color: #fff; }
.tab-badge {
  font-style: normal;
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
}
.tab-btn.active .tab-badge { background: var(--rose); color: #fff; }

.toolbar-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.toolbar-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.filter-bar { display: flex; gap: 7px; flex-wrap: wrap; }
.f-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 13px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.f-pill.active { background: #fff; color: #08090c; border-color: #fff; }
.f-pill small { opacity: 0.72; }

.mini-search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--text-3);
  min-width: 210px;
}
.mini-search input { border: none; background: transparent; color: #fff; font-size: 12.5px; outline: none; flex: 1; min-width: 0; }
.mini-search input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; display: none; }
.search-clear {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.12);
  color: var(--text-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.search-clear:hover { background: rgba(255, 255, 255, 0.22); color: #fff; }

.batch-bar {
  padding: 13px 16px;
  border-radius: 14px;
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.35);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.batch-info { display: flex; align-items: center; gap: 8px; font-size: 13px; flex-wrap: wrap; }
.batch-info span { font-size: 12px; color: var(--text-2); }
.batch-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1; justify-content: flex-end; }
.batch-input { max-width: 280px; padding: 7px 11px; font-size: 12.5px; }

.conflict-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(244, 63, 94, 0.16);
  border: 1px solid rgba(244, 63, 94, 0.4);
  color: #fda4af;
  font-size: 13px;
}

.state-box {
  padding: 64px 20px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-2);
}
.state-ico {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: rgba(244, 63, 94, 0.14);
  color: var(--rose);
  display: grid;
  place-items: center;
}
.state-box h2, .state-box h3 { color: #fff; }
.state-box p { font-size: 13.5px; color: var(--text-3); max-width: 440px; }

.workbench {
  display: grid;
  grid-template-columns: 380px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.queue-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: calc(100vh - 210px);
  overflow-y: auto;
  padding-right: 4px;
}
.q-item {
  display: grid;
  grid-template-columns: 20px 104px 1fr;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.q-item.q-btn { grid-template-columns: 104px 1fr; }
.q-item:hover { background: var(--panel-2); }
.q-item.active { border-color: var(--rose); background: rgba(244, 63, 94, 0.1); }
.q-check { display: grid; place-items: center; cursor: pointer; }
.q-check input { width: 15px; height: 15px; accent-color: var(--rose); cursor: pointer; }
.q-thumb { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-radius: 8px; background: #000; }
.q-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.q-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.q-ver { font-size: 11px; color: var(--text-3); font-weight: 700; }
.q-title { font-size: 13.5px; font-weight: 700; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-sub { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-3); flex-wrap: wrap; }
.cc-mini { padding: 0 5px; border-radius: 4px; background: rgba(45, 212, 191, 0.2); color: var(--cyan); font-size: 10px; font-weight: 800; }
.rep-mini { padding: 0 5px; border-radius: 4px; background: rgba(244, 63, 94, 0.2); color: #fda4af; font-size: 10px; font-weight: 700; }
.seed-tag { padding: 1px 6px; border-radius: 5px; background: rgba(245, 158, 11, 0.18); color: #fbbf24; font-size: 10.5px; font-weight: 700; }

.detail-pane {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.preview-box {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 450px;
  background: #000;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--border);
}
.review-video { width: 100%; height: 100%; object-fit: contain; }
.preview-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.preview-kbd-hint {
  font-size: 12px;
  color: var(--text-3);
}
.preview-kbd-hint kbd {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--border-strong);
  color: var(--text-2);
  font-size: 11px;
}
.rev-speed-bar {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--text-3);
}
.sp-pill {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.sp-pill.active {
  background: var(--rose);
  border-color: var(--rose);
  color: #fff;
}

.meta-block { display: flex; flex-direction: column; gap: 10px; }
.m-badges { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.m-chip { padding: 2px 8px; border-radius: 6px; background: rgba(255, 255, 255, 0.06); font-size: 12px; color: var(--text-2); }
.m-chip.cyan { background: rgba(45, 212, 191, 0.16); color: var(--cyan); }
.m-chip.amber { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }
.ml-auto { margin-left: auto; }
.meta-block h2 { font-size: 20px; font-weight: 800; }
.m-desc { font-size: 13.5px; color: var(--text-2); line-height: 1.55; }
.m-info { display: flex; gap: 16px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-3); }
.prev-note {
  padding: 9px 12px;
  border-radius: 9px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.3);
  color: #fde68a;
  font-size: 12.5px;
}
.report-callout {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(244, 63, 94, 0.12);
  border: 1px solid rgba(244, 63, 94, 0.34);
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.report-callout.cyan {
  background: rgba(45, 212, 191, 0.1);
  border-color: rgba(45, 212, 191, 0.32);
}
.report-callout p { color: #fff; line-height: 1.5; }

.decision-box {
  border-top: 1px solid var(--border);
  padding-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.preset-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.preset-label { font-size: 12px; color: var(--text-3); }
.preset-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--panel-2);
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.preset-chip:hover { color: #fff; border-color: var(--border-strong); }
.decision-box label { font-size: 13px; font-weight: 600; color: var(--text-2); }
.dec-actions { display: flex; gap: 10px; flex-wrap: wrap; }

.btn-mint { background: var(--emerald); color: #04130d; font-weight: 700; }
.btn-mint:hover:not(:disabled) { background: #34d399; }
.btn-danger {
  background: rgba(244, 63, 94, 0.16);
  color: #fda4af;
  border: 1px solid rgba(244, 63, 94, 0.38);
}
.btn-danger:hover:not(:disabled) { background: rgba(244, 63, 94, 0.3); color: #fff; }

@media (max-width: 1080px) {
  .workbench { grid-template-columns: 1fr; }
  .queue-list { max-height: 310px; }
}
@media (max-width: 900px) {
  .review-page { padding: 14px 14px 36px; }
  .kpi-grid { grid-template-columns: 1fr; }
  .batch-controls { justify-content: flex-start; }
  .batch-input { max-width: 100%; }
}

.kpi-label,.kpi-sub{color:#aeb0bc}
@media(max-width:900px){
.kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.kpi-card{min-width:0;align-items:center;padding:10px 2px;text-align:center;gap:5px}
.kpi-val{font-size:21px}.kpi-label{font-size:11px}
.kpi-sub,.tab-count,.tab-badge,.hero-kicker,.hero-copy p,.rev-hero p{display:none}
.hero-copy h1,.rev-hero h1{font-size:20px}
.studio-tabs,.sec-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}
.tab-btn{display:flex;justify-content:center;padding:10px 0;min-width:0;gap:4px;font-size:13px}
.rev-hero,.studio-hero{padding:14px;gap:12px;align-items:center;display:flex;flex-wrap:wrap;flex-direction:row;justify-content:space-between}
.rev-hero button,.hero-actions button{font-size:12px;padding:8px 12px}
}
@media(max-width:460px){.tab-btn .r-ico{display:none}}
</style>
