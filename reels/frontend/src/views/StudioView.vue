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
  type StudioAppeal,
  type StudioDraft,
  type StudioWorkItem
} from '../api/studioApi'
import CreatorAnalyticsPanel from '../components/CreatorAnalyticsPanel.vue'
import ModerationLogModal from '../components/ModerationLogModal.vue'
import ReelIcon from '../components/ReelIcon.vue'
import { notify, reelsSession } from '../stores/session'

const MAX_VIDEO_BYTES = 200 * 1024 * 1024 // 200 MiB
const MAX_DURATION_SEC = 900 // 15 分钟
const MAX_COVER_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_CAPTION_BYTES = 512 * 1024 // 512KB

type StudioTab = 'mine' | 'analytics' | 'upload' | 'drafts' | 'appeals'

const activeTab = ref<StudioTab>('mine')
const loading = ref(true)
const works = ref<StudioWorkItem[]>([])
const drafts = ref<StudioDraft[]>([])
const appeals = ref<StudioAppeal[]>([])
const statusFilter = ref<'ALL' | StudioStatus>('ALL')
const searchKw = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const actionBusyId = ref<number | null>(null)

function clearWorkSearch() {
  searchKw.value = ''
  searchInput.value?.focus()
}

// 投稿 / 修改重提 / 云端草稿表单
const activeDraftId = ref<number | null>(null)
const draftLoadedNotice = ref(false)
const draftSaving = ref(false)
const lastDraftSavedAt = ref('')

const resubmitTarget = ref<{ id: number; version: number; title: string } | null>(null)
const title = ref('')
const category = ref<'sports' | 'audio' | 'camera' | 'outdoor'>('sports')
const description = ref('')
const tags = ref('')
const durationSec = ref<number>(15)
const originalConfirmed = ref(false)

const videoFile = ref<File | null>(null)
const videoPreviewUrl = ref('')
const probedDurationSec = ref<number | null>(null)
const coverFile = ref<File | null>(null)
const coverPreviewUrl = ref('')
const captionFile = ref<File | null>(null)
const captionSnippet = ref('')

const uploading = ref(false)
const uploadPct = ref(0)
const uploadError = ref('')
let cancelUploadFn: (() => void) | null = null

// 申诉弹窗
const appealModalWork = ref<StudioWorkItem | null>(null)
const appealReason = ref('')
const appealSubmitting = ref(false)

// 审计日志弹窗
const logTarget = ref<{ id: number; title: string } | null>(null)

const isAdmin = computed(() => reelsSession.me.role === 'ADMIN')

const statusTabs: Array<{ key: 'ALL' | StudioStatus; label: string }> = [
  { key: 'ALL', label: '全部作品' },
  { key: 'PENDING', label: '审核中' },
  { key: 'PUBLIC', label: '已公开' },
  { key: 'REJECTED', label: '已驳回' },
  { key: 'OFFLINE', label: '已下架' },
  { key: 'WITHDRAWN', label: '已撤回' }
]

const stats = computed(() => ({
  total: works.value.length,
  pending: works.value.filter((w) => w.status === 'PENDING').length,
  pub: works.value.filter((w) => w.status === 'PUBLIC').length,
  attention: works.value.filter((w) => w.status === 'REJECTED' || w.status === 'OFFLINE').length,
  drafts: drafts.value.length,
  openAppeals: appeals.value.filter((a) => a.status === 'OPEN').length
}))

const filteredWorks = computed(() => {
  const kw = searchKw.value.trim().toLowerCase()
  return works.value.filter((w) => {
    if (statusFilter.value !== 'ALL' && w.status !== statusFilter.value) return false
    if (kw && !w.title.toLowerCase().includes(kw) && !(w.tags || '').toLowerCase().includes(kw)) return false
    return true
  })
})

function countByStatus(st: 'ALL' | StudioStatus): number {
  if (st === 'ALL') return works.value.length
  return works.value.filter((w) => w.status === st).length
}

function statusBadgeClass(st: StudioStatus): string {
  return `st-${st.toLowerCase()}`
}

function appealStatusLabel(st: string): string {
  if (st === 'OPEN') return '申诉处理中'
  if (st === 'UPHELD') return '申诉已支持'
  if (st === 'REJECTED') return '申诉未通过'
  return st
}

function revokePreviews() {
  if (videoPreviewUrl.value) {
    URL.revokeObjectURL(videoPreviewUrl.value)
    videoPreviewUrl.value = ''
  }
  if (coverPreviewUrl.value) {
    URL.revokeObjectURL(coverPreviewUrl.value)
    coverPreviewUrl.value = ''
  }
}

function resetForm() {
  activeDraftId.value = null
  draftLoadedNotice.value = false
  lastDraftSavedAt.value = ''
  resubmitTarget.value = null
  title.value = ''
  category.value = 'sports'
  description.value = ''
  tags.value = ''
  durationSec.value = 15
  originalConfirmed.value = false
  videoFile.value = null
  probedDurationSec.value = null
  coverFile.value = null
  captionFile.value = null
  captionSnippet.value = ''
  uploadError.value = ''
  uploadPct.value = 0
  revokePreviews()
}

async function loadAllStudioData() {
  if (reelsSession.me.id <= 0 || isAdmin.value) {
    works.value = []
    drafts.value = []
    appeals.value = []
    loading.value = false
    return
  }
  loading.value = true
  try {
    const [wRes, dRes, aRes] = await Promise.all([
      studioApi.listWorks('mine'),
      studioApi.listDrafts().catch(() => ({ items: [] as StudioDraft[] })),
      studioApi.listAppeals('mine').catch(() => ({ items: [] as StudioAppeal[] }))
    ])
    works.value = Array.isArray(wRes.items) ? wRes.items : []
    drafts.value = Array.isArray(dRes.items) ? dRes.items : []
    appeals.value = Array.isArray(aRes.items) ? aRes.items : []
  } catch (e: any) {
    notify(e.message || '加载创作者工作台数据失败', 'error')
  } finally {
    loading.value = false
  }
}

function onVideoPicked(ev: Event) {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  uploadError.value = ''
  const isMp4 = f.type === 'video/mp4' || f.name.toLowerCase().endsWith('.mp4')
  if (!isMp4) {
    notify('仅支持上传 H.264 编码的 MP4 视频文件', 'error')
    input.value = ''
    return
  }
  if (f.size <= 32) {
    notify('视频文件为空或已损坏，请重新选择', 'error')
    input.value = ''
    return
  }
  if (f.size > MAX_VIDEO_BYTES) {
    notify('视频文件超过 200 MiB 限制，请压缩后重试', 'error')
    input.value = ''
    return
  }
  if (videoPreviewUrl.value) URL.revokeObjectURL(videoPreviewUrl.value)
  videoFile.value = f
  probedDurationSec.value = null
  const url = URL.createObjectURL(f)
  videoPreviewUrl.value = url

  const probe = document.createElement('video')
  probe.preload = 'metadata'
  probe.src = url
  probe.onloadedmetadata = () => {
    if (videoPreviewUrl.value !== url) return
    if (probe.duration && Number.isFinite(probe.duration)) {
      const realSec = Math.ceil(probe.duration)
      probedDurationSec.value = realSec
      if (probe.duration > MAX_DURATION_SEC + 0.05) {
        const msg = `视频真实时长为 ${realSec} 秒，超过 900 秒（15 分钟）限制`
        uploadError.value = msg
        notify(msg, 'error')
        videoFile.value = null
        probedDurationSec.value = null
        URL.revokeObjectURL(url)
        videoPreviewUrl.value = ''
        input.value = ''
        return
      }
      durationSec.value = Math.max(1, Math.min(MAX_DURATION_SEC, realSec))
    }
  }
  probe.onerror = () => {
    if (videoPreviewUrl.value !== url) return
    uploadError.value = '浏览器未能解析该视频轨，提交时服务端将校验 H.264 MP4 与可选 AAC 编码'
  }
}

function onCoverPicked(ev: Event) {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  const okType =
    f.type === 'image/jpeg' ||
    f.type === 'image/png' ||
    /\.(jpg|jpeg|png)$/i.test(f.name)
  if (!okType) {
    notify('封面仅支持 JPG 或 PNG 格式图片', 'error')
    input.value = ''
    return
  }
  if (f.size > MAX_COVER_BYTES) {
    notify('封面图片超过 5MB 限制，请重新选择', 'error')
    input.value = ''
    return
  }
  if (coverPreviewUrl.value) URL.revokeObjectURL(coverPreviewUrl.value)
  coverFile.value = f
  coverPreviewUrl.value = URL.createObjectURL(f)
}

async function onCaptionPicked(ev: Event) {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  if (!f.name.toLowerCase().endsWith('.vtt') && f.type !== 'text/vtt') {
    notify('字幕文件仅支持 .vtt (WebVTT) 格式', 'error')
    input.value = ''
    return
  }
  if (f.size > MAX_CAPTION_BYTES) {
    notify('字幕文件限 512KB 以内', 'error')
    input.value = ''
    return
  }
  try {
    const text = (await f.text()).replace(/^\uFEFF/, '').trimStart()
    if (!text.startsWith('WEBVTT')) {
      notify('字幕内容须以 WEBVTT 开头', 'error')
      input.value = ''
      return
    }
    captionFile.value = f
    captionSnippet.value = text.split(/\r?\n/).slice(0, 4).join(' / ')
  } catch {
    notify('读取字幕文件失败', 'error')
    input.value = ''
  }
}

function clearCaptionFile() {
  captionFile.value = null
  captionSnippet.value = ''
}

function startResubmit(item: StudioWorkItem) {
  revokePreviews()
  activeDraftId.value = null
  draftLoadedNotice.value = false
  resubmitTarget.value = { id: item.id, version: item.version, title: item.title }
  title.value = item.title
  category.value = item.category || 'sports'
  description.value = item.description || ''
  tags.value = item.tags || (item.tagList ? item.tagList.join(',') : '')
  durationSec.value = item.durationSec || 15
  originalConfirmed.value = true
  videoFile.value = null
  coverFile.value = null
  captionFile.value = null
  captionSnippet.value = ''
  uploadError.value = ''
  activeTab.value = 'upload'
}

function resumeDraft(d: StudioDraft) {
  revokePreviews()
  activeDraftId.value = d.id
  draftLoadedNotice.value = true
  lastDraftSavedAt.value = d.updatedAt
  if (d.targetVideo > 0 && d.targetVersion > 0) {
    resubmitTarget.value = { id: d.targetVideo, version: d.targetVersion, title: d.title || `稿件 #${d.targetVideo}` }
  } else {
    resubmitTarget.value = null
  }
  title.value = d.title || ''
  category.value = d.category || 'sports'
  description.value = d.description || ''
  tags.value = d.tags || ''
  durationSec.value = d.durationSec || 15
  originalConfirmed.value = Boolean(d.original)
  videoFile.value = null
  coverFile.value = null
  captionFile.value = null
  captionSnippet.value = ''
  uploadError.value = ''
  activeTab.value = 'upload'
  notify('已恢复云端草稿元数据，请重新选择本地 MP4 视频与封面后提交', 'info')
}

async function saveCloudDraft() {
  if (draftSaving.value) return
  if (!title.value.trim() && !description.value.trim() && !tags.value.trim()) {
    notify('请先填写标题或简介后再保存草稿', 'info')
    return
  }
  draftSaving.value = true
  try {
    const res = await studioApi.saveDraft({
      id: activeDraftId.value || undefined,
      targetVideo: resubmitTarget.value?.id || 0,
      targetVersion: resubmitTarget.value?.version || 0,
      title: title.value.trim(),
      category: category.value,
      description: description.value.trim(),
      tags: tags.value.trim(),
      durationSec: Math.max(1, Math.min(MAX_DURATION_SEC, Math.round(durationSec.value || 15))),
      original: originalConfirmed.value
    })
    activeDraftId.value = res.id
    lastDraftSavedAt.value = res.draft?.updatedAt || '刚刚'
    notify('草稿元数据已同步至云端，切换设备登录可继续编辑（需重选本地文件）', 'success')
    const dRes = await studioApi.listDrafts().catch(() => ({ items: drafts.value }))
    drafts.value = dRes.items
  } catch (e: any) {
    notify(e.message || '保存草稿失败', 'error')
  } finally {
    draftSaving.value = false
  }
}

async function removeDraft(id: number) {
  try {
    await studioApi.deleteDraft(id)
    drafts.value = drafts.value.filter((d) => d.id !== id)
    if (activeDraftId.value === id) {
      activeDraftId.value = null
      draftLoadedNotice.value = false
    }
    notify('草稿已删除', 'success')
  } catch (e: any) {
    notify(e.message || '删除草稿失败', 'error')
  }
}

async function submitUpload() {
  uploadError.value = ''
  if (!title.value.trim()) {
    uploadError.value = '请填写视频标题'
    return
  }
  if (!videoFile.value) {
    uploadError.value = resubmitTarget.value
      ? '修改重提需要重新选择本地 MP4 视频文件'
      : '请选择要上传的 MP4 视频文件（≤200 MiB，≤900 秒）'
    return
  }
  if (videoFile.value.size > MAX_VIDEO_BYTES) {
    uploadError.value = '视频文件超过 200 MiB 限制，请压缩后重试'
    return
  }
  if (probedDurationSec.value !== null && probedDurationSec.value > MAX_DURATION_SEC) {
    uploadError.value = `视频时长 ${probedDurationSec.value} 秒，超过 900 秒（15 分钟）限制`
    return
  }
  if (durationSec.value > MAX_DURATION_SEC) {
    uploadError.value = '视频时长不可超过 900 秒（15 分钟）'
    return
  }
  if (!coverFile.value) {
    uploadError.value = resubmitTarget.value
      ? '修改重提需要重新选择封面图片（JPG/PNG）'
      : '请选择视频封面图片（JPG/PNG，≤5MB）'
    return
  }
  if (!originalConfirmed.value) {
    uploadError.value = '请先勾选原创声明与内容合规承诺'
    return
  }

  const fd = new FormData()
  fd.append('file', videoFile.value)
  fd.append('cover', coverFile.value)
  if (captionFile.value) {
    fd.append('caption', captionFile.value)
  }
  fd.append('title', title.value.trim())
  fd.append('category', category.value)
  fd.append('description', description.value.trim())
  fd.append('tags', tags.value.trim())
  fd.append('durationSec', String(Math.max(1, Math.min(MAX_DURATION_SEC, Math.round(durationSec.value || 10)))))
  fd.append('original', 'true')

  if (resubmitTarget.value) {
    fd.append('id', String(resubmitTarget.value.id))
    fd.append('version', String(resubmitTarget.value.version))
  }
  if (activeDraftId.value) {
    fd.append('draftId', String(activeDraftId.value))
  }

  uploading.value = true
  uploadPct.value = 0
  try {
    await reelsApi.uploadStudioVideo(
      fd,
      (pct) => {
        uploadPct.value = pct
      },
      (abort) => {
        cancelUploadFn = abort
      }
    )
    notify(resubmitTarget.value ? '修改已重新提交审核' : '投稿已提交，等待审核', 'success')
    resetForm()
    activeTab.value = 'mine'
    statusFilter.value = 'ALL'
    await loadAllStudioData()
  } catch (e: any) {
    uploadError.value = e.message || '上传失败，请检查文件或网络后重试'
    if (e.status === 409) {
      notify('作品版本已更新，已为您刷新最新列表', 'error')
      await loadAllStudioData()
    }
  } finally {
    uploading.value = false
    cancelUploadFn = null
  }
}

function cancelUpload() {
  if (cancelUploadFn) cancelUploadFn()
}

async function handleSelfDecision(item: StudioWorkItem, action: 'withdraw' | 'offline') {
  actionBusyId.value = item.id
  try {
    await reelsApi.studioDecision({
      id: item.id,
      version: item.version,
      action,
      reason: action === 'withdraw' ? '创作者主动撤回投稿' : '创作者主动下架作品'
    })
    notify(action === 'withdraw' ? '已撤回该稿件' : '已主动下架该作品', 'success')
    await loadAllStudioData()
  } catch (e: any) {
    if (e.status === 409) {
      notify('该作品审核状态刚发生变更，已自动刷新', 'error')
      await loadAllStudioData()
    } else {
      notify(e.message || '操作失败', 'error')
    }
  } finally {
    actionBusyId.value = null
  }
}

function openAppealModal(item: StudioWorkItem) {
  appealModalWork.value = item
  appealReason.value = ''
}

async function submitAppeal() {
  const work = appealModalWork.value
  if (!work) return
  const reason = appealReason.value.trim()
  if (reason.length < 5) {
    notify('请至少输入 5 个字的申诉说明', 'error')
    return
  }
  appealSubmitting.value = true
  try {
    await studioApi.createAppeal(work.id, reason)
    notify('申诉已提交，审核团队将在审核台优先复核', 'success')
    appealModalWork.value = null
    appealReason.value = ''
    await loadAllStudioData()
  } catch (e: any) {
    notify(e.message || '提交申诉失败', 'error')
    if (e.status === 409) await loadAllStudioData()
  } finally {
    appealSubmitting.value = false
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

onMounted(() => {
  if (reelsSession.loaded) loadAllStudioData()
})

watch(
  () => [reelsSession.loaded, reelsSession.me.id, reelsSession.me.role],
  ([loaded]) => {
    if (loaded) loadAllStudioData()
  }
)

onBeforeUnmount(() => {
  revokePreviews()
})
</script>

<template>
  <div class="studio-page">
    <!-- Top Workspace Header -->
    <header class="studio-hero">
      <div class="hero-copy">
        <span class="hero-kicker">REELSHUB CREATOR STUDIO</span>
        <h1>光年创作者工作台</h1>
        <p>发布作品、继续编辑草稿，查看审核进度和申诉结果。</p>
      </div>

      <div v-if="reelsSession.me.id > 0 && !isAdmin" class="hero-actions">
        <button
          type="button"
          :class="['btn', activeTab === 'upload' ? 'btn-rose' : 'btn-rose']"
          @click="activeTab = 'upload'"
        >
          <ReelIcon name="upload" :size="15" />
          <span>发布新视频</span>
        </button>
        <router-link
          v-if="stats.pub > 0"
          :to="`/channel/${encodeURIComponent(works.find((w) => w.status === 'PUBLIC')?.creatorHandle || '@creator' + reelsSession.me.id)}`"
          class="btn btn-glass"
        >
          <ReelIcon name="user" :size="14" />
          <span>我的频道</span>
        </router-link>
        <button type="button" class="btn btn-glass" @click="loadAllStudioData">
          <ReelIcon name="refresh" :size="14" />
          <span>刷新数据</span>
        </button>
      </div>
    </header>

    <!-- Guest Guard -->
    <div v-if="reelsSession.loaded && reelsSession.me.id <= 0" class="state-box">
      <div class="state-ico"><ReelIcon name="lock" :size="28" /></div>
      <h2>登录光年视界账号，开启创作工作台</h2>
      <p>支持本地 MP4 视频与封面上传、跨设备云端草稿保存、审核进度追踪与驳回申诉。</p>
      <button type="button" class="btn btn-rose" @click="reelsSession.authOpen = true">立即登录 / 注册</button>
    </div>

    <!-- Admin Role Separation Notice -->
    <div v-else-if="reelsSession.loaded && isAdmin" class="state-box">
      <div class="state-ico"><ReelIcon name="shield" :size="28" /></div>
      <h2>当前为审核管理员账号</h2>
      <p>为保障审投职责隔离，审核管理员账号不可直接提交创作者稿件。请前往内容审核台处理队列、举报与申诉。</p>
      <router-link to="/review" class="btn btn-rose">前往内容审核台</router-link>
    </div>

    <template v-else>
      <!-- Studio KPI Metrics -->
      <section class="kpi-grid" aria-label="创作数据概览">
        <div class="kpi-card">
          <span class="kpi-label">全部作品</span>
          <strong class="kpi-val">{{ stats.total }}</strong>
          <span class="kpi-sub">已公开 {{ stats.pub }} 条</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">待审核</span>
          <strong class="kpi-val amber">{{ stats.pending }}</strong>
          <span class="kpi-sub">等待审核员复核</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">待修改</span>
          <strong class="kpi-val rose">{{ stats.attention }}</strong>
          <span class="kpi-sub">支持重提或发起申诉</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">云端草稿</span>
          <strong class="kpi-val cyan">{{ stats.drafts }}</strong>
          <span class="kpi-sub">申诉处理中 {{ stats.openAppeals }} 条</span>
        </div>
      </section>

      <!-- Workspace Primary Tabs -->
      <nav class="studio-tabs" aria-label="创作者工作台功能区">
        <button
          type="button"
          :class="['tab-btn', { active: activeTab === 'mine' }]"
          @click="activeTab = 'mine'"
        >
          <ReelIcon name="film" :size="15" />
          <span>我的作品</span>
          <em class="tab-count">{{ works.length }}</em>
        </button>
        <button
          type="button"
          :class="['tab-btn', { active: activeTab === 'analytics' }]"
          @click="activeTab = 'analytics'"
        >
          <ReelIcon name="bar-chart" :size="15" />
          <span>数据分析</span>
        </button>
        <button
          type="button"
          :class="['tab-btn', { active: activeTab === 'upload' }]"
          @click="activeTab = 'upload'"
        >
          <ReelIcon name="upload" :size="15" />
          <span>{{ resubmitTarget ? '修改重提' : '投稿发布' }}</span>
        </button>
        <button
          type="button"
          :class="['tab-btn', { active: activeTab === 'drafts' }]"
          @click="activeTab = 'drafts'"
        >
          <ReelIcon name="clock" :size="15" />
          <span>草稿箱</span>
          <em class="tab-count">{{ drafts.length }}</em>
        </button>
        <button
          type="button"
          :class="['tab-btn', { active: activeTab === 'appeals' }]"
          @click="activeTab = 'appeals'"
        >
          <ReelIcon name="shield" :size="15" />
          <span>申诉记录</span>
          <em class="tab-count">{{ appeals.length }}</em>
        </button>
      </nav>

      <!-- TAB 1: My Works -->
      <section v-if="activeTab === 'mine'" class="section-stack">
        <div class="toolbar-row">
          <div class="status-bar">
            <button
              v-for="t in statusTabs"
              :key="t.key"
              type="button"
              :class="['st-pill', { active: statusFilter === t.key }]"
              @click="statusFilter = t.key"
            >
              <span>{{ t.label }}</span>
              <small>{{ countByStatus(t.key) }}</small>
            </button>
          </div>
          <div class="mini-search">
            <ReelIcon name="search" :size="14" />
            <input
              ref="searchInput"
              v-model="searchKw"
              type="search"
              placeholder="搜索我的作品标题或标签…"
              aria-label="搜索作品"
              @keydown.esc="clearWorkSearch"
            />
            <button
              v-if="searchKw"
              type="button"
              class="search-clear"
              aria-label="清空搜索"
              @click="clearWorkSearch"
            >
              <ReelIcon name="close" :size="12" />
            </button>
          </div>
        </div>

        <div v-if="loading" class="state-box">正在同步我的作品列表…</div>

        <div v-else-if="filteredWorks.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="film" :size="26" /></div>
          <h3>{{ works.length === 0 ? '尚未发布任何原创作品' : '当前筛选条件下暂无作品' }}</h3>
          <p>上传 MP4 原创视频与高清封面即可提交审核，审核通过后将在发现首页与沉浸流展示。</p>
          <button type="button" class="btn btn-rose" @click="resetForm(); activeTab = 'upload'">
            <ReelIcon name="upload" :size="15" />
            <span>发布新视频</span>
          </button>
        </div>

        <div v-else class="works-list">
          <article v-for="w in filteredWorks" :key="w.id" class="work-card">
            <div class="w-thumb">
              <img :src="w.posterUrl" :alt="w.title" loading="lazy" />
              <span class="w-ver">v{{ w.version }}</span>
              <span class="w-dur">{{ formatDuration(w.durationSec) }}</span>
              <span v-if="w.hasCaption" class="w-cc" title="已挂载 WebVTT 字幕">CC</span>
            </div>

            <div class="w-body">
              <div class="w-head">
                <span :class="['st-badge', statusBadgeClass(w.status)]">
                  {{ STUDIO_STATUS_LABELS[w.status] || w.status }}
                </span>
                <span class="w-cat">{{ CAT_LABELS[w.category] || w.category }}</span>
                <span v-if="w.openAppealCount && w.openAppealCount > 0" class="appeal-flag">
                  申诉复核中
                </span>
                <span class="w-time">{{ w.createdAt }}</span>
              </div>

              <h3 class="w-title">{{ w.title }}</h3>
              <p class="w-desc">{{ w.description || '创作者未填写视频简介' }}</p>

              <div class="w-metrics">
                <span>{{ w.viewCount || 0 }} 次观看</span>
                <span>·</span>
                <span>{{ w.likeCount || 0 }} 点赞</span>
                <span>·</span>
                <span>{{ w.commentCount || 0 }} 评论</span>
                <span v-if="w.hasCaption">· 已含 .vtt 字幕</span>
              </div>

              <div v-if="w.reviewNote" class="review-note">
                <ReelIcon name="alert" :size="14" />
                <span>审核备注：{{ w.reviewNote }}</span>
              </div>

              <div class="w-actions">
                <router-link v-if="w.status === 'PUBLIC'" :to="`/watch/${w.id}`" class="btn btn-rose btn-sm">
                  <ReelIcon name="play" :size="13" />
                  <span>观看公开页</span>
                </router-link>

                <button
                  v-if="w.status === 'PENDING'"
                  type="button"
                  class="btn btn-glass btn-sm"
                  :disabled="actionBusyId === w.id"
                  @click="handleSelfDecision(w, 'withdraw')"
                >
                  撤回投稿
                </button>

                <button
                  v-if="w.status === 'PUBLIC'"
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="actionBusyId === w.id"
                  @click="handleSelfDecision(w, 'offline')"
                >
                  主动下架
                </button>

                <button
                  v-if="w.status === 'REJECTED' || w.status === 'WITHDRAWN' || w.status === 'OFFLINE'"
                  type="button"
                  class="btn btn-rose btn-sm"
                  @click="startResubmit(w)"
                >
                  修改并重新提交
                </button>

                <button
                  v-if="(w.status === 'REJECTED' || w.status === 'OFFLINE') && !(w.openAppealCount && w.openAppealCount > 0)"
                  type="button"
                  class="btn btn-outline btn-sm"
                  @click="openAppealModal(w)"
                >
                  发起申诉
                </button>

                <button
                  type="button"
                  class="btn btn-glass btn-sm"
                  @click="logTarget = { id: w.id, title: w.title }"
                >
                  <ReelIcon name="clock" :size="13" />
                  <span>审片日志</span>
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>

      <!-- TAB 1.5: Creator Analytics -->
      <CreatorAnalyticsPanel v-else-if="activeTab === 'analytics'" />

      <!-- TAB 2: Upload / Resubmit / Draft Editor -->
      <section v-else-if="activeTab === 'upload'" class="upload-card">
        <div v-if="resubmitTarget" class="banner banner-amber">
          <div class="banner-text">
            <strong>正在修改重提：{{ resubmitTarget.title }}</strong>
            <span>（稿件 #{{ resubmitTarget.id }} · 基于版本 v{{ resubmitTarget.version }}，提交后版本号自动递增，需重新选择本地 MP4 视频与封面）</span>
          </div>
          <button type="button" class="btn btn-glass btn-sm" @click="resetForm">改为新投稿</button>
        </div>

        <div v-if="draftLoadedNotice" class="banner banner-cyan">
          <div class="banner-text">
            <strong>已加载云端草稿 #{{ activeDraftId }}（最近保存：{{ lastDraftSavedAt }}）</strong>
            <span>跨设备草稿仅同步文本与分区配置；提交审核前请重新选择本地 MP4 视频与封面图片（以及可选 .vtt 字幕）。</span>
          </div>
          <button type="button" class="btn btn-glass btn-sm" @click="resetForm">新建空白稿件</button>
        </div>

        <form class="upload-grid" @submit.prevent="submitUpload">
          <!-- Left Media Pickers (EXACT input[type=file] order: 0=MP4, 1=Cover, 2=VTT) -->
          <div class="media-col">
            <div class="field">
              <div class="field-head">
                <label>1. 视频正片（H.264 MP4，≤200 MiB，≤900 秒）*</label>
                <span v-if="videoFile" class="ok-pill">已就绪</span>
              </div>
              <label class="dropzone">
                <input type="file" accept="video/mp4,.mp4" @change="onVideoPicked" />
                <template v-if="videoFile">
                  <video :src="videoPreviewUrl" controls class="preview-video"></video>
                  <div class="file-meta">
                    <strong>{{ videoFile.name }}</strong>
                    <span>{{ formatBytes(videoFile.size) }} · 约 {{ durationSec }} 秒</span>
                  </div>
                </template>
                <div v-else class="drop-empty">
                  <ReelIcon name="upload" :size="24" />
                  <strong>点击选择本地 MP4 视频文件</strong>
                  <span>支持 H.264 编码 MP4（可选 AAC 音轨），限 200 MiB / 最长 15 分钟</span>
                </div>
              </label>
            </div>

            <div class="field">
              <div class="field-head">
                <label>2. 视频封面（JPG / PNG，≤5MB）*</label>
                <span v-if="coverFile" class="ok-pill">已就绪</span>
              </div>
              <label class="dropzone cover-zone">
                <input type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" @change="onCoverPicked" />
                <template v-if="coverFile">
                  <img :src="coverPreviewUrl" alt="封面预览" class="preview-cover" />
                  <div class="file-meta">
                    <strong>{{ coverFile.name }}</strong>
                    <span>{{ formatBytes(coverFile.size) }}</span>
                  </div>
                </template>
                <div v-else class="drop-empty compact">
                  <ReelIcon name="plus" :size="20" />
                  <strong>点击选择高清封面图片</strong>
                  <span>推荐 16:9 或 9:16，JPG / PNG 格式，最大 5MB</span>
                </div>
              </label>
            </div>

            <div class="field">
              <div class="field-head">
                <label>3. 可选字幕轨道（.vtt，≤512KB）</label>
                <button v-if="captionFile" type="button" class="link-btn" @click="clearCaptionFile">移除字幕</button>
              </div>
              <label class="dropzone caption-zone">
                <input type="file" accept=".vtt,text/vtt" @change="onCaptionPicked" />
                <template v-if="captionFile">
                  <div class="caption-ready">
                    <div class="file-meta">
                      <strong>{{ captionFile.name }}</strong>
                      <span>{{ formatBytes(captionFile.size) }}</span>
                    </div>
                    <p class="caption-snip">{{ captionSnippet }}</p>
                  </div>
                </template>
                <div v-else class="drop-empty mini">
                  <span>可选：上传标准 WEBVTT（.vtt）字幕文件，播放端将自动加载字幕轨</span>
                </div>
              </label>
            </div>
          </div>

          <!-- Right Metadata Form -->
          <div class="meta-col">
            <div class="field">
              <div class="field-head">
                <label for="st-title">视频标题 *</label>
                <span class="char-cnt">{{ title.length }} / 80</span>
              </div>
              <input
                id="st-title"
                v-model="title"
                class="input"
                maxlength="80"
                placeholder="输入清晰准确的作品标题…"
                required
              />
            </div>

            <div class="row-2">
              <div class="field">
                <label for="st-cat">内容分区 *</label>
                <select id="st-cat" v-model="category" class="select">
                  <option value="sports">运动</option>
                  <option value="audio">声学</option>
                  <option value="camera">影像</option>
                  <option value="outdoor">山野</option>
                </select>
              </div>
              <div class="field">
                <label for="st-dur">预估时长（1–900 秒）</label>
                <input id="st-dur" v-model.number="durationSec" type="number" min="1" max="900" class="input" />
              </div>
            </div>

            <div class="field">
              <div class="field-head">
                <label for="st-desc">作品简介</label>
                <span class="char-cnt">{{ description.length }} / 400</span>
              </div>
              <textarea
                id="st-desc"
                v-model="description"
                class="textarea"
                rows="4"
                maxlength="400"
                placeholder="介绍拍摄器材、实测亮点、场景参数或创作背景…"
              ></textarea>
            </div>

            <div class="field">
              <label for="st-tags">话题标签（逗号分隔）</label>
              <input id="st-tags" v-model="tags" class="input" placeholder="例如：碳板跑鞋, 晨跑实测, 露营装备" />
            </div>

            <!-- Single checkbox inside .upload-grid (preserved for suite.mjs) -->
            <label class="orig-check">
              <input v-model="originalConfirmed" type="checkbox" />
              <span>我确认本作品为原创或已取得合法发布授权，内容与字幕符合光年视界社区审核规范。</span>
            </label>

            <!-- Upload Progress -->
            <div v-if="uploading" class="prog-box">
              <div class="prog-head">
                <span>正在上传视频与素材并校验媒体轨…</span>
                <strong>{{ uploadPct }}%</strong>
              </div>
              <div class="prog-bar">
                <div class="prog-fill" :style="{ width: uploadPct + '%' }"></div>
              </div>
              <div class="prog-foot">
                <span class="prog-tip">请勿关闭页面，校验完成后将自动进入待审队列</span>
                <button type="button" class="btn btn-glass btn-sm" @click="cancelUpload">取消上传</button>
              </div>
            </div>

            <div v-if="uploadError" class="err-box">
              <ReelIcon name="alert" :size="15" />
              <span>{{ uploadError }}</span>
            </div>

            <div class="form-acts">
              <button type="submit" class="btn btn-rose" :disabled="uploading">
                <ReelIcon name="upload" :size="15" />
                <span>{{ uploading ? '上传提交中…' : resubmitTarget ? '重新提交审核' : '提交审核并发布' }}</span>
              </button>
              <button type="button" class="btn btn-outline" :disabled="uploading || draftSaving" @click="saveCloudDraft">
                <ReelIcon name="clock" :size="14" />
                <span>{{ draftSaving ? '保存中…' : activeDraftId ? '更新云端草稿' : '保存云端草稿' }}</span>
              </button>
              <button type="button" class="btn btn-glass" :disabled="uploading" @click="resetForm">清空重填</button>
            </div>

            <p v-if="lastDraftSavedAt" class="draft-hint">
              已同步至云端草稿箱（{{ lastDraftSavedAt }}），更换设备登录同一账号可随时继续编辑。
            </p>
          </div>
        </form>
      </section>

      <!-- TAB 3: Cloud Drafts -->
      <section v-else-if="activeTab === 'drafts'" class="section-stack">
        <div class="banner banner-cyan">
          <div class="banner-text">
            <strong>跨设备云端草稿箱</strong>
            <span>草稿会安全保存在服务端（仅保留标题、分区、简介、标签与重提关联信息）；恢复草稿提交审核时请重新选择本地 MP4 与封面文件。</span>
          </div>
          <button type="button" class="btn btn-rose btn-sm" @click="resetForm(); activeTab = 'upload'">新建投稿</button>
        </div>

        <div v-if="drafts.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="clock" :size="26" /></div>
          <h3>暂无云端草稿</h3>
          <p>在投稿编辑页点击「保存云端草稿」，即可跨设备同步未完成的稿件元数据。</p>
          <button type="button" class="btn btn-rose" @click="activeTab = 'upload'">去撰写新稿件</button>
        </div>

        <div v-else class="draft-grid">
          <article v-for="d in drafts" :key="d.id" class="draft-card">
            <div class="d-top">
              <span class="w-cat">{{ CAT_LABELS[d.category] || d.category }}</span>
              <span v-if="d.targetVideo > 0" class="resubmit-pill">关联重提 #{{ d.targetVideo }} · v{{ d.targetVersion }}</span>
              <span class="d-time">{{ d.updatedAt }}</span>
            </div>
            <h3>{{ d.title || '未命名草稿' }}</h3>
            <p class="d-desc">{{ d.description || '尚未填写简介内容' }}</p>
            <div v-if="d.tags" class="d-tags">标签：{{ d.tags }}</div>
            <div class="d-note">需在继续编辑时重新选择本地 MP4 视频与封面文件</div>
            <div class="d-actions">
              <button type="button" class="btn btn-rose btn-sm" @click="resumeDraft(d)">继续编辑</button>
              <button type="button" class="btn btn-glass btn-sm" @click="removeDraft(d.id)">
                <ReelIcon name="trash" :size="13" />
                <span>删除草稿</span>
              </button>
            </div>
          </article>
        </div>
      </section>

      <!-- TAB 4: Creator Appeals -->
      <section v-else class="section-stack">
        <div v-if="appeals.length === 0" class="state-box">
          <div class="state-ico"><ReelIcon name="shield" :size="26" /></div>
          <h3>暂无申诉记录</h3>
          <p>当作品被驳回或下架且您对处理结果存在异议时，可在「我的作品」对应卡片上点击「发起申诉」。</p>
          <button type="button" class="btn btn-glass" @click="activeTab = 'mine'">返回我的作品</button>
        </div>

        <div v-else class="appeal-list">
          <article v-for="ap in appeals" :key="ap.id" class="appeal-card">
            <img :src="ap.posterUrl" :alt="ap.title" class="ap-thumb" />
            <div class="ap-body">
              <div class="ap-head">
                <span :class="['st-badge', ap.status === 'OPEN' ? 'st-pending' : ap.status === 'UPHELD' ? 'st-public' : 'st-rejected']">
                  {{ appealStatusLabel(ap.status) }}
                </span>
                <span class="w-cat">针对版本 v{{ ap.version }}（原状态：{{ STUDIO_STATUS_LABELS[ap.sourceStatus] || ap.sourceStatus }}）</span>
                <span class="w-time">{{ ap.createdAt }}</span>
              </div>
              <h3>{{ ap.title }}</h3>
              <div class="ap-box">
                <strong>我的申诉理由：</strong>
                <span>{{ ap.reason }}</span>
              </div>
              <div v-if="ap.reply" class="ap-reply">
                <strong>审核团队回复：</strong>
                <span>{{ ap.reply }}</span>
              </div>
              <div v-else class="ap-waiting">申诉已进入管理员复核队列，处理完成后将同步更新作品状态。</div>
            </div>
          </article>
        </div>
      </section>
    </template>

    <!-- Creator Appeal Submission Modal -->
    <div v-if="appealModalWork" class="modal-mask" @click.self="appealModalWork = null">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="发起审核申诉">
        <div class="modal-head">
          <h3>对审核结论发起申诉</h3>
          <button type="button" class="x-btn" aria-label="关闭" @click="appealModalWork = null">
            <ReelIcon name="close" :size="15" />
          </button>
        </div>
        <div class="modal-target">
          <strong>{{ appealModalWork.title }}</strong>
          <span>稿件 #{{ appealModalWork.id }} · 版本 v{{ appealModalWork.version }} · {{ STUDIO_STATUS_LABELS[appealModalWork.status] }}</span>
          <p v-if="appealModalWork.reviewNote">原审核备注：{{ appealModalWork.reviewNote }}</p>
        </div>
        <div class="field">
          <label for="ap-reason">申诉依据与补充说明（5–400 字）*</label>
          <textarea
            id="ap-reason"
            v-model="appealReason"
            class="textarea"
            rows="4"
            maxlength="400"
            placeholder="请客观说明作品版权来源、画面/音轨符合规范的理由或希望人工复核的要点…"
          ></textarea>
        </div>
        <div class="modal-acts">
          <button type="button" class="btn btn-glass" @click="appealModalWork = null">取消</button>
          <button type="button" class="btn btn-rose" :disabled="appealSubmitting" @click="submitAppeal">
            {{ appealSubmitting ? '提交中…' : '提交申诉' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Moderation Log Modal -->
    <ModerationLogModal
      :video-id="logTarget?.id || null"
      :video-title="logTarget?.title || ''"
      @close="logTarget = null"
    />
  </div>
</template>

<style scoped>
.studio-page {
  max-width: 1220px;
  margin: 0 auto;
  padding: 24px 28px 56px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.studio-hero {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  padding: 22px 24px;
  border-radius: 18px;
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.12) 0%, var(--panel) 52%, var(--panel-2) 100%);
  border: 1px solid var(--border);
}
.hero-kicker {
  display: inline-block;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--rose);
  margin-bottom: 6px;
}
.hero-copy h1 { font-size: 25px; font-weight: 800; line-height: 1.2; }
.hero-copy p { font-size: 13.5px; color: var(--text-2); margin-top: 6px; max-width: 600px; }
.hero-actions { display: flex; gap: 10px; flex-wrap: wrap; }

/* KPI Strip */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.kpi-card {
  padding: 15px 17px;
  border-radius: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.kpi-label { font-size: 12px; color: var(--text-3); font-weight: 600; }
.kpi-val { font-size: 26px; font-weight: 800; font-variant-numeric: tabular-nums; color: #fff; }
.kpi-val.amber { color: var(--amber); }
.kpi-val.rose { color: var(--rose); }
.kpi-val.cyan { color: var(--cyan); }
.kpi-sub { font-size: 11.5px; color: var(--text-3); }

/* Tabs */
.studio-tabs {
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
.tab-btn:hover { background: rgba(255, 255, 255, 0.05); color: #fff; }
.tab-btn.active {
  background: var(--panel-2);
  border-color: var(--border-strong);
  color: #fff;
}
.tab-count {
  font-style: normal;
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-2);
}
.tab-btn.active .tab-count { background: var(--rose); color: #fff; }

.section-stack { display: flex; flex-direction: column; gap: 16px; }
.toolbar-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.status-bar { display: flex; gap: 7px; flex-wrap: wrap; }
.st-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.st-pill.active { background: #fff; color: #08090c; border-color: #fff; }
.st-pill small { opacity: 0.72; }

.mini-search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 999px;
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--text-3);
  min-width: 220px;
}
.mini-search input {
  border: none;
  background: transparent;
  color: #fff;
  font-size: 12.5px;
  outline: none;
  flex: 1;
  min-width: 0;
}
.mini-search input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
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
.search-clear:hover {
  background: rgba(255, 255, 255, 0.22);
  color: #fff;
}

.state-box {
  padding: 60px 24px;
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
.state-box p { font-size: 13.5px; color: var(--text-3); max-width: 460px; line-height: 1.55; }

/* Works List */
.works-list { display: flex; flex-direction: column; gap: 14px; }
.work-card {
  display: grid;
  grid-template-columns: 236px 1fr;
  gap: 18px;
  padding: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  transition: border-color 0.16s;
}
.work-card:hover { border-color: var(--border-strong); }

.w-thumb {
  position: relative;
  aspect-ratio: 16 / 10;
  border-radius: 11px;
  overflow: hidden;
  background: #000;
}
.w-thumb img { width: 100%; height: 100%; object-fit: cover; }
.w-ver {
  position: absolute;
  top: 7px;
  left: 7px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(8, 9, 12, 0.84);
  font-size: 11px;
  font-weight: 700;
}
.w-dur {
  position: absolute;
  right: 7px;
  bottom: 7px;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.84);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.w-cc {
  position: absolute;
  left: 7px;
  bottom: 7px;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(45, 212, 191, 0.9);
  color: #061414;
  font-size: 10px;
  font-weight: 800;
}

.w-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.w-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.w-cat { font-size: 11.5px; color: var(--text-2); padding: 2px 8px; border-radius: 6px; background: rgba(255, 255, 255, 0.06); }
.appeal-flag {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.16);
  color: var(--cyan);
}
.w-time { font-size: 12px; color: var(--text-3); margin-left: auto; }
.w-title { font-size: 16.5px; font-weight: 700; line-height: 1.35; }
.w-desc { font-size: 13px; color: var(--text-2); line-height: 1.5; }
.w-metrics { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-3); flex-wrap: wrap; }
.review-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(244, 63, 94, 0.13);
  border: 1px solid rgba(244, 63, 94, 0.34);
  color: #fda4af;
  font-size: 12.5px;
}
.w-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; padding-top: 4px; }

.btn-danger {
  background: rgba(244, 63, 94, 0.15);
  color: #fda4af;
  border: 1px solid rgba(244, 63, 94, 0.38);
}
.btn-danger:hover:not(:disabled) { background: rgba(244, 63, 94, 0.28); color: #fff; }

/* Banners */
.banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 13px 16px;
  border-radius: 12px;
  font-size: 13px;
}
.banner-text { display: flex; flex-direction: column; gap: 2px; line-height: 1.45; }
.banner-amber {
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.34);
  color: #fde68a;
}
.banner-cyan {
  background: rgba(45, 212, 191, 0.1);
  border: 1px solid rgba(45, 212, 191, 0.3);
  color: #99f6e4;
}

/* Upload Card */
.upload-card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.upload-grid {
  display: grid;
  grid-template-columns: 390px 1fr;
  gap: 24px;
}
.media-col, .meta-col { display: flex; flex-direction: column; gap: 15px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.field label { font-size: 13px; font-weight: 600; color: var(--text-2); }
.char-cnt { font-size: 11.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.ok-pill {
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.16);
  color: #34d399;
  font-size: 11px;
  font-weight: 700;
}
.link-btn { border: none; background: transparent; color: var(--rose); font-size: 12px; font-weight: 600; cursor: pointer; }
.row-2 { display: grid; grid-template-columns: 1fr 140px; gap: 12px; }

.dropzone {
  position: relative;
  border: 1.5px dashed var(--border-strong);
  border-radius: 12px;
  background: var(--panel-2);
  padding: 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.16s, background-color 0.16s;
}
.dropzone:hover { border-color: var(--rose); background: rgba(244, 63, 94, 0.06); }
.dropzone input[type='file'] { display: none; }
.drop-empty {
  padding: 24px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
  text-align: center;
}
.drop-empty.compact { padding: 18px 12px; }
.drop-empty.mini { padding: 10px 8px; font-size: 12px; color: var(--text-3); }
.drop-empty span { font-size: 12px; color: var(--text-3); }
.preview-video { width: 100%; max-height: 215px; border-radius: 8px; background: #000; }
.preview-cover { width: 100%; max-height: 165px; object-fit: cover; border-radius: 8px; }
.file-meta { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--text-2); }
.file-meta strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.caption-ready { display: flex; flex-direction: column; gap: 4px; }
.caption-snip { font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.orig-check {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--panel-2);
  border: 1px solid var(--border);
  font-size: 13px;
  color: var(--text-2);
  cursor: pointer;
}
.orig-check input { margin-top: 3px; accent-color: var(--rose); }

.prog-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--panel-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.prog-head { display: flex; justify-content: space-between; font-size: 13px; }
.prog-bar { height: 7px; border-radius: 999px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
.prog-fill { height: 100%; background: var(--rose); transition: width 0.15s; }
.prog-foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.prog-tip { font-size: 11.5px; color: var(--text-3); }

.err-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(244, 63, 94, 0.15);
  border: 1px solid rgba(244, 63, 94, 0.4);
  color: #fda4af;
  font-size: 13px;
}
.form-acts { display: flex; gap: 10px; flex-wrap: wrap; }
.draft-hint { font-size: 12px; color: var(--cyan); }

/* Draft Grid */
.draft-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.draft-card {
  padding: 16px;
  border-radius: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.d-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.resubmit-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(245, 158, 11, 0.16);
  color: #fbbf24;
  font-size: 11px;
  font-weight: 700;
}
.d-time { margin-left: auto; font-size: 11.5px; color: var(--text-3); }
.draft-card h3 { font-size: 16px; font-weight: 700; }
.d-desc { font-size: 13px; color: var(--text-2); line-height: 1.5; }
.d-tags { font-size: 12px; color: var(--text-3); }
.d-note {
  font-size: 12px;
  color: #99f6e4;
  background: rgba(45, 212, 191, 0.08);
  padding: 6px 10px;
  border-radius: 8px;
}
.d-actions { display: flex; gap: 8px; margin-top: auto; padding-top: 4px; }

/* Appeals */
.appeal-list { display: flex; flex-direction: column; gap: 14px; }
.appeal-card {
  display: grid;
  grid-template-columns: 180px 1fr;
  gap: 16px;
  padding: 14px;
  border-radius: 14px;
  background: var(--panel);
  border: 1px solid var(--border);
}
.ap-thumb { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-radius: 10px; background: #000; }
.ap-body { display: flex; flex-direction: column; gap: 8px; }
.ap-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ap-box, .ap-reply {
  padding: 9px 12px;
  border-radius: 9px;
  font-size: 13px;
  line-height: 1.5;
}
.ap-box { background: var(--panel-2); color: var(--text-2); }
.ap-reply { background: rgba(16, 185, 129, 0.11); border: 1px solid rgba(16, 185, 129, 0.3); color: #a7f3d0; }
.ap-waiting { font-size: 12.5px; color: var(--text-3); }

/* Appeal Modal */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(4, 6, 10, 0.78);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 115;
}
.modal-box {
  width: min(500px, 100%);
  background: var(--panel);
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.modal-head { display: flex; justify-content: space-between; align-items: center; }
.x-btn {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.modal-target {
  padding: 11px 13px;
  border-radius: 10px;
  background: var(--panel-2);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
  color: var(--text-2);
}
.modal-target strong { color: #fff; font-size: 14px; }
.modal-acts { display: flex; justify-content: flex-end; gap: 10px; }

@media (max-width: 1024px) {
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .upload-grid { grid-template-columns: 1fr; }
}
@media (max-width: 900px) {
  .studio-page { padding: 14px 14px 36px; }
  .studio-hero { padding: 16px; }
  .draft-grid { grid-template-columns: 1fr; }
}
@media (max-width: 680px) {
  .work-card, .appeal-card { grid-template-columns: 1fr; }
  .row-2 { grid-template-columns: 1fr; }
}

.kpi-label,.kpi-sub{color:#aeb0bc}
@media(max-width:900px){
.kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.kpi-card{min-width:0;align-items:center;padding:10px 2px;text-align:center;gap:5px}
.kpi-val{font-size:21px}.kpi-label{font-size:11px}
.kpi-sub,.tab-count,.tab-badge,.hero-kicker,.hero-copy p,.rev-hero p{display:none}
.hero-copy h1,.rev-hero h1{font-size:20px}
.studio-tabs{display:flex;overflow-x:auto;scrollbar-width:none;gap:4px}
.studio-tabs::-webkit-scrollbar{display:none}
.sec-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}
.tab-btn{display:flex;flex:none;justify-content:center;padding:9px 11px;min-width:0;gap:4px;font-size:12.5px}
.rev-hero,.studio-hero{padding:14px;gap:12px;align-items:center;display:flex;flex-wrap:wrap;flex-direction:row;justify-content:space-between}
.rev-hero button,.hero-actions button{font-size:12px;padding:8px 12px}
}
@media(max-width:460px){.tab-btn .r-ico{display:none}}
</style>
