<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, requestReelsAd, type EcoAd, type ShortVideo } from '../api/client'
import { copyWatchLink, placeCaptions, playedSeconds, watchClock } from '../api/playback'
import ChannelMark from '../components/ChannelMark.vue'
import CommentContent from '../components/CommentContent.vue'
import CoverImage from '../components/CoverImage.vue'
import MomentBookmarksPanel from '../components/MomentBookmarksPanel.vue'
import PlayQueuePanel from '../components/PlayQueuePanel.vue'
import ReelAdCard from '../components/ReelAdCard.vue'
import ReelIcon from '../components/ReelIcon.vue'
import ReportVideo from '../components/ReportVideo.vue'
import SleepTimerMenu, { type SleepTimerChoice, type SleepTimerMode } from '../components/SleepTimerMenu.vue'
import WatchLater from '../components/WatchLater.vue'
import {
  addVideoMoment,
  clearVideoMoments,
  momentsState,
  removeVideoMoment,
  syncMomentsContext,
  updateVideoMomentNote
} from '../stores/moments'
import {
  addToQueue,
  clearQueue,
  isInQueue,
  playQueueState,
  promoteQueueItem,
  removeFromQueue,
  syncQueueOwner,
  type QueueVideoItem
} from '../stores/playQueue'
import {
  DEFAULT_WATCH_PREFS,
  WATCH_SPEED_OPTIONS,
  loadWatchPrefs,
  prefsStorageFallback,
  saveWatchPrefs
} from '../stores/playbackPrefs'
import { notify, openPrivacyPanel, reelsSession, reportVideoProgressSafely } from '../stores/session'

const route = useRoute()
const router = useRouter()

const speedOptions = [...WATCH_SPEED_OPTIONS]
const initialPrefs = loadWatchPrefs()

const theater = ref(initialPrefs.theater)
const captions = ref(false)
const captionsOn = ref(initialPrefs.captionsOn)
const autoNext = ref(initialPrefs.autoNext)
const looping = ref(initialPrefs.loop)
const inPip = ref(false)
const pipSupported = ref(typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && Boolean(document.pictureInPictureEnabled))
const expanded = ref(false)
const portrait = ref(false)
const speedMenuOpen = ref(false)
const sleepMenuOpen = ref(false)
const queueOpen = ref(false)
const momentOpen = ref(false)
const shareMenuOpen = ref(false)
const reasonOpen = ref(false)
const kbdHelpOpen = ref(false)
const privacyOpen = ref(false)
const sleepMode = ref<SleepTimerMode>('off')
const sleepRemainingSec = ref(0)
const sleepSelectedMinutes = ref(0)
const sleepPaused = ref(false)
let sleepInterval = 0
let wasPlayingBeforePrivacy = false
let pausedCountdownByPrivacy = false
let returnFocusBeforePrivacy: HTMLElement | null = null
const commentInputEl = ref<HTMLInputElement | null>(null)
const tapPulse = ref<'left' | 'right' | ''>('')
let tapPulseTimer = 0

const video = ref<ShortVideo | null>(null)
const related = ref<ShortVideo[]>([])
// Keep the queue in this component only. A visitor without an account should not loop between two clips.
const playedInQueue = new Set<number>()
watch(
  () => reelsSession.me.id,
  (uid) => {
    playedInQueue.clear()
    syncQueueOwner(uid)
    queueOpen.value = false
    momentOpen.value = false
  },
  { immediate: true }
)
const sidebarWeb = ref<{site:string;category:string}|null>(null)
let placementSeq=0
async function showSidebar(seq:number,category:string) {
  const call=++placementSeq
  sidebarWeb.value=null
  sidebarAd.value=null
  const placement=!reelsSession.me.id && await (window as any).Eco?.web?.(category)
  if(seq!==loadSeq||call!==placementSeq)return
  if(placement){ sidebarWeb.value=placement;return }
  const ad=await requestReelsAd(2100,category)
  if(seq===loadSeq&&call===placementSeq)sidebarAd.value=ad?.title?ad:null
}
const sidebarAd = ref<EcoAd | null>(null)
const loading = ref(true)
const errorMsg = ref('')

const videoEl = ref<HTMLVideoElement | null>(null)
const playerBoxEl = ref<HTMLElement | null>(null)
const progressTrackEl = ref<HTMLElement | null>(null)

const paused = ref(false)
const muted = ref(initialPrefs.muted)
const volume = ref(initialPrefs.volume)
const playbackRate = ref(initialPrefs.speed)
const currentTime = ref(0)
const duration = ref(10)
const draggingProgress = ref(false)
const hoverRatio = ref<number | null>(null)
const videoError = ref(false)

// 浮层即时提示（快进/快退/音量/倍速）
const hudText = ref('')
let hudTimer = 0
function flashHud(text: string) {
  hudText.value = text
  window.clearTimeout(hudTimer)
  hudTimer = window.setTimeout(() => {
    hudText.value = ''
  }, 950)
}

// 播完自动连播倒计时
const UPNEXT_TOTAL_SEC = 5
const upNextCountdown = ref(0)
let countdownTimer = 0
function clearUpNextCountdown() {
  window.clearInterval(countdownTimer)
  countdownTimer = 0
  upNextCountdown.value = 0
}
function cancelUpNextCountdown() {
  if (upNextCountdown.value <= 0) return
  clearUpNextCountdown()
  flashHud('已取消自动连播')
}

function clearSleepInterval() {
  window.clearInterval(sleepInterval)
  sleepInterval = 0
}

function triggerSleepStop() {
  clearSleepInterval()
  clearUpNextCountdown()
  sleepMode.value = 'off'
  sleepRemainingSec.value = 0
  sleepSelectedMinutes.value = 0
  sleepMenuOpen.value = false
  sleepPaused.value = true
  const el = videoEl.value
  if (el && !el.paused) {
    flushWatchProgress(true)
    el.pause()
  }
  paused.value = true
  flashHud('睡眠定时已暂停播放')
}

function setSleepTimer(choice: SleepTimerChoice) {
  clearSleepInterval()
  sleepMenuOpen.value = false
  sleepPaused.value = false
  if (choice === 'off') {
    sleepMode.value = 'off'
    sleepRemainingSec.value = 0
    sleepSelectedMinutes.value = 0
    flashHud('已关闭睡眠定时')
    return
  }
  if (choice === 'end') {
    sleepMode.value = 'end'
    sleepRemainingSec.value = 0
    sleepSelectedMinutes.value = 0
    flashHud('将在播完本集后停止')
    return
  }
  sleepMode.value = 'timer'
  sleepSelectedMinutes.value = choice
  sleepRemainingSec.value = choice * 60
  flashHud(`睡眠定时：${choice} 分钟后暂停`)
  sleepInterval = window.setInterval(() => {
    if (sleepRemainingSec.value <= 1) {
      triggerSleepStop()
    } else {
      sleepRemainingSec.value -= 1
    }
  }, 1000)
}

function cycleSleepTimer() {
  const order: SleepTimerChoice[] = ['off', 'end', 15, 30, 60]
  const current: SleepTimerChoice =
    sleepMode.value === 'off'
      ? 'off'
      : sleepMode.value === 'end'
        ? 'end'
        : ([15, 30, 60].includes(sleepSelectedMinutes.value) ? (sleepSelectedMinutes.value as SleepTimerChoice) : 15)
  const idx = order.indexOf(current)
  setSleepTimer(order[(idx + 1) % order.length])
}

function extendSleepAndPlay(minutes = 10) {
  clearSleepInterval()
  sleepPaused.value = false
  sleepMode.value = 'timer'
  sleepSelectedMinutes.value = minutes
  sleepRemainingSec.value = minutes * 60
  flashHud(`已延长 ${minutes} 分钟后暂停`)
  sleepInterval = window.setInterval(() => {
    if (sleepRemainingSec.value <= 1) {
      triggerSleepStop()
    } else {
      sleepRemainingSec.value -= 1
    }
  }, 1000)
  const el = videoEl.value
  if (el) {
    if (el.ended) {
      el.currentTime = 0
      currentTime.value = 0
    }
    el.play().then(() => (paused.value = false)).catch(() => {})
  }
}

function resumeFromSleep() {
  sleepPaused.value = false
  const el = videoEl.value
  if (!el) return
  if (el.ended) {
    el.currentTime = 0
    currentTime.value = 0
  }
  el.play().then(() => (paused.value = false)).catch(() => {})
}

// 移动端双击左右快进/快退
let lastTapTime = 0
let lastTapSide: 'left' | 'right' | 'center' | '' = ''
let singleTapTimer = 0

// 评论
const comments = ref<any[]>([])
const commentInput = ref('')
const commentBusy = ref(false)

// 3秒前景有效观看门控
const clock = watchClock()
let activeWatchEpoch = 0
let loadSeq = 0

const videoId = computed(() => Number(route.params.id || 0))
const momentAccountLabel = computed(() =>
  reelsSession.me.id > 0 ? reelsSession.me.username || `账号 #${reelsSession.me.id}` : '当前游客'
)
watch(
  () => [reelsSession.me.id, videoId.value] as const,
  ([uid, vid]) => {
    syncMomentsContext(uid, vid)
  },
  { immediate: true }
)

function toggleQueuePanel() {
  const next = !queueOpen.value
  queueOpen.value = next
  if (next && window.innerWidth <= 1080) momentOpen.value = false
}

function toggleMomentPanel() {
  const next = !momentOpen.value
  momentOpen.value = next
  if (next && window.innerWidth <= 1080) queueOpen.value = false
}

function handleAddMoment(note: string) {
  const sec = Math.max(0, Math.floor(videoEl.value?.currentTime ?? currentTime.value))
  const added = addVideoMoment(sec, note)
  if (!added) { if (momentsState.error) notify(momentsState.error, "error"); return }
  const stamp = formatClock(added.sec)
  flashHud(`已标记 ${stamp}`)
  notify(
    reelsSession.historyPaused
      ? `已本机标记 ${stamp}（观看历史已暂停）`
      : `已添加时间点书签 ${stamp}`,
    'success'
  )
}

function handleSeekMoment(sec: number) {
  jumpToTimestamp(sec)
  if (window.innerWidth <= 1080) momentOpen.value = false
}

function handleRemoveMoment(id: string) {
  removeVideoMoment(id)
  if(momentsState.error)return notify(momentsState.error, "error")
  notify('已移除时间点书签', 'info')
}

function handleUpdateMoment(payload: { id: string; note: string }) {
  const updated = updateVideoMomentNote(payload.id, payload.note)
  if (!updated) {
    if (momentsState.error) notify(momentsState.error, 'error')
    return
  }
  notify('已更新书签备注', 'success')
}

function handleClearMoments() {
  clearVideoMoments()
  if(momentsState.error)return notify(momentsState.error, "error")
  notify('已清空本视频时间点书签', 'info')
}

const queuedNext = computed<QueueVideoItem | null>(() =>
  playQueueState.items.find((item) => item.id !== videoId.value) || null
)
const hasQueuedNext = computed(() => Boolean(queuedNext.value))
const nextVideo = computed<ShortVideo | QueueVideoItem | null>(() => queuedNext.value || related.value[0] || null)

function addRelatedToQueue(item: ShortVideo) {
  const status = addToQueue(item)
  if (status === 'added') {
    notify(`已加入播放队列（共 ${playQueueState.items.length} 个）`, 'success')
  } else {
    notify('该视频已在播放队列中', 'info')
  }
}

function handleRemoveFromQueue(id: number) {
  removeFromQueue(id)
  notify('已移出播放队列', 'info')
}

function handlePromoteQueue(id: number) {
  promoteQueueItem(id)
  notify('已设为队列下一条播放', 'success')
}

function handleClearQueue() {
  clearQueue()
  notify('已清空播放队列', 'info')
}

function playFromQueue(id: number) {
  clearUpNextCountdown()
  removeFromQueue(id)
  queueOpen.value = false
  router.push(`/watch/${id}`)
}
const progressPercent = computed(() => {
  if (!duration.value || duration.value <= 0) return 0
  return Math.min(100, Math.max(0, (currentTime.value / duration.value) * 100))
})
const hoverClock = computed(() => {
  if (hoverRatio.value === null) return ''
  return formatClock(hoverRatio.value * duration.value)
})

function persistPlaybackPrefs() {
  saveWatchPrefs({
    speed: playbackRate.value,
    autoNext: autoNext.value,
    volume: volume.value,
    muted: muted.value,
    theater: theater.value,
    loop: looping.value,
    captionsOn: captionsOn.value
  })
}

const hasCustomPrefs = computed(
  () =>
    playbackRate.value !== DEFAULT_WATCH_PREFS.speed ||
    autoNext.value !== DEFAULT_WATCH_PREFS.autoNext ||
    looping.value !== DEFAULT_WATCH_PREFS.loop ||
    theater.value !== DEFAULT_WATCH_PREFS.theater
)

function resetPlaybackPrefs() {
  playbackRate.value = DEFAULT_WATCH_PREFS.speed
  autoNext.value = DEFAULT_WATCH_PREFS.autoNext
  looping.value = DEFAULT_WATCH_PREFS.loop
  theater.value = DEFAULT_WATCH_PREFS.theater
  captionsOn.value = DEFAULT_WATCH_PREFS.captionsOn
  if (videoEl.value) {
    videoEl.value.playbackRate = playbackRate.value
    const track = videoEl.value.textTracks[0]
    if (track) track.mode = captionsOn.value ? 'showing' : 'hidden'
  }
  persistPlaybackPrefs()
  flashHud('已恢复默认播放偏好')
}

function toggleAutoNext() {
  autoNext.value = !autoNext.value
  flashHud(autoNext.value ? '已开启自动连播' : '已关闭自动连播')
}

watch([autoNext, theater, looping, captionsOn], () => {
  persistPlaybackPrefs()
  if (!autoNext.value) clearUpNextCountdown()
})

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function channelPath(handle: string): string {
  return `/channel/${encodeURIComponent(handle)}`
}

function resetWatchGate() {
  clock.reset()
  activeWatchEpoch = reelsSession.historyEpoch
}

function flushWatchProgress(force = false) {
  const v = video.value
  const el = videoEl.value
  if (!v || !el || videoError.value) return
  if (!clock.due(el, force)) return
  reportVideoProgressSafely(v, Math.max(1, Math.floor(el.currentTime)), activeWatchEpoch, playedSeconds(el))
}

function toggleCaptions() {
  const track = videoEl.value?.textTracks[0]
  if (!track) return
  captionsOn.value = !captionsOn.value
  track.mode = captionsOn.value ? 'showing' : 'hidden'
  flashHud(captionsOn.value ? '字幕已开启' : '字幕已关闭')
}

function setSpeed(rate: number) {
  playbackRate.value = rate
  speedMenuOpen.value = false
  if (videoEl.value) videoEl.value.playbackRate = rate
  persistPlaybackPrefs()
  flashHud(`倍速 ${rate}x`)
}

function stepSpeed(delta: number) {
  const idx = speedOptions.indexOf(playbackRate.value)
  const base = idx >= 0 ? idx : 2
  const next = speedOptions[(base + delta + speedOptions.length) % speedOptions.length]
  setSpeed(next)
}

function seekBy(deltaSec: number) {
  const el = videoEl.value
  if (!el || !duration.value) return
  const maxPos = deltaSec > 0 && duration.value > 1 ? duration.value - 0.25 : duration.value
  const target = Math.max(0, Math.min(maxPos, el.currentTime + deltaSec))
  el.currentTime = target
  currentTime.value = target
  flashHud(deltaSec > 0 ? `快进 ${deltaSec} 秒` : `快退 ${Math.abs(deltaSec)} 秒`)
}

function setVolumeLevel(val: number) {
  const clamped = Math.max(0, Math.min(1, Number(val)))
  volume.value = clamped
  muted.value = clamped === 0
  if (videoEl.value) {
    videoEl.value.volume = clamped
    videoEl.value.muted = muted.value
  }
  persistPlaybackPrefs()
}

function playNextEpisode() {
  clearUpNextCountdown()
  if (!nextVideo.value) return
  const targetId = nextVideo.value.id
  if (isInQueue(targetId)) {
    removeFromQueue(targetId)
  }
  queueOpen.value = false
  router.push(`/watch/${targetId}`)
}

function replayCurrent() {
  clearUpNextCountdown()
  sleepPaused.value = false
  const el = videoEl.value
  if (!el) return
  el.currentTime = 0
  currentTime.value = 0
  el.play().then(() => (paused.value = false)).catch(() => {})
}

function seekToEdge(edge: 'start' | 'end') {
  const el = videoEl.value
  if (!el || !duration.value) return
  const target = edge === 'start' ? 0 : Math.max(0, duration.value - 0.5)
  el.currentTime = target
  currentTime.value = target
  flashHud(edge === 'start' ? '回到开头' : '跳至结尾')
}

function shortcut(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (kbdHelpOpen.value) {
      kbdHelpOpen.value = false
      e.preventDefault()
      return
    }
    if (speedMenuOpen.value) {
      speedMenuOpen.value = false
      e.preventDefault()
      return
    }
    if (sleepMenuOpen.value) {
      sleepMenuOpen.value = false
      e.preventDefault()
      return
    }
    if (queueOpen.value) {
      queueOpen.value = false
      e.preventDefault()
      return
    }
    if (momentOpen.value) {
      momentOpen.value = false
      e.preventDefault()
      return
    }
    if (shareMenuOpen.value) {
      shareMenuOpen.value = false
      e.preventDefault()
      return
    }
    if (reasonOpen.value) {
      reasonOpen.value = false
      e.preventDefault()
      return
    }
    if (upNextCountdown.value > 0) {
      cancelUpNextCountdown()
      e.preventDefault()
      return
    }
  }
  if (
    !videoEl.value ||
    privacyOpen.value ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    reelsSession.authOpen ||
    document.querySelector('dialog[open],[role=dialog]:not(.watch-kbd-dialog)')
  ) {
    return
  }
  if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return

  const el = videoEl.value
  if (e.key === '?' || (e.shiftKey && e.key === '/')) {
    kbdHelpOpen.value = !kbdHelpOpen.value
    e.preventDefault()
    return
  }
  if (e.shiftKey && e.key.toLowerCase() === 'n') {
    if (nextVideo.value) {
      playNextEpisode()
      e.preventDefault()
    }
    return
  }
  if (e.shiftKey && e.key.toLowerCase() === 'z') {
    if (sleepMode.value !== 'off') setSleepTimer('off')
    e.preventDefault()
    return
  }
  if (e.shiftKey && e.key.toLowerCase() === 'b') {
    handleAddMoment('')
    e.preventDefault()
    return
  }
  if (e.key === '>') {
    stepSpeed(1)
    e.preventDefault()
    return
  }
  if (e.key === '<') {
    stepSpeed(-1)
    e.preventDefault()
    return
  }
  if (/^[0-9]$/.test(e.key) && duration.value > 0) {
    const pct = Number(e.key) / 10
    const target = pct * duration.value
    el.currentTime = target
    currentTime.value = target
    flashHud(`跳转至 ${Math.round(pct * 100)}%`)
    e.preventDefault()
    return
  }

  switch (e.key.toLowerCase()) {
    case ' ':
      if ((e.target as HTMLElement)?.closest('a,button')) return
      togglePlay()
      break
    case 'k':
      togglePlay()
      break
    case 'm':
      toggleMute()
      break
    case 'f':
      toggleFullscreen()
      break
    case 't':
      theater.value = !theater.value
      flashHud(theater.value ? '影院模式' : '标准视图')
      break
    case 'r':
      toggleLoop()
      break
    case 'p':
      togglePip()
      break
    case 'c':
      if (captions.value) toggleCaptions()
      else return
      break
    case 's':
      stepSpeed(1)
      break
    case 'z':
      cycleSleepTimer()
      break
    case 'q':
      toggleQueuePanel()
      break
    case 'b':
      toggleMomentPanel()
      break
    case 'a':
      toggleAutoNext()
      break
    case 'arrowleft':
      seekBy(-5)
      break
    case 'arrowright':
      seekBy(5)
      break
    case 'j':
      seekBy(-10)
      break
    case 'l':
      seekBy(10)
      break
    case 'arrowup':
      setVolumeLevel(volume.value + 0.1)
      flashHud(`音量 ${Math.round(volume.value * 100)}%`)
      break
    case 'arrowdown':
      setVolumeLevel(volume.value - 0.1)
      flashHud(`音量 ${Math.round(volume.value * 100)}%`)
      break
    default:
      return
  }
  e.preventDefault()
}

async function loadWatchPage() {
  const id = videoId.value
  if (!id) {
    errorMsg.value = '无效的视频编号'
    loading.value = false
    return
  }
  const seq = ++loadSeq
  clearUpNextCountdown()
  speedMenuOpen.value = false
  sleepMenuOpen.value = false
  sleepPaused.value = false
  loading.value = true
  errorMsg.value = ''
  videoError.value = false
  sidebarWeb.value = null
  sidebarAd.value = null
  expanded.value = false
  captions.value = false
  currentTime.value = 0
  portrait.value = false
  resetWatchGate()

  try {
    const [allRes, relRes, cmtRes] = await Promise.all([
      reelsApi.listVideos({ id }),
      reelsApi.listVideos({ related: id }).catch(() => ({ items: [] as ShortVideo[], total: 0 })),
      reelsApi.listComments(id).catch(() => ({ items: [] as any[] }))
    ])
    if (seq !== loadSeq) return
    const found = allRes.items.find((item) => item.id === id) || null
    if (!found) {
      video.value = null
      errorMsg.value = '该视频不存在、已下架或暂未公开'
      loading.value = false
      return
    }
    video.value = found
    removeFromQueue(found.id)
    reelsSession.deletedHistoryIds.delete(found.id)
    duration.value = found.durationSec || 10
    playedInQueue.add(id)
    const candidates=(relRes.items.length > 0 ? relRes.items : allRes.items).filter(item=>item.id!==id)
    const remaining=candidates.filter(item=>!playedInQueue.has(item.id))
    related.value = [...remaining,...candidates.filter(item=>playedInQueue.has(item.id))].slice(0,10)
    comments.value = cmtRes.items || []
    loading.value = false

    reelsApi.recordView(id).catch(() => {})
    void showSidebar(seq,found.category)
  } catch (e: any) {
    if (seq !== loadSeq) return
    loading.value = false
    errorMsg.value = e.message || '加载视频详情失败'
  }
}

function getInitialStartPos(v: ShortVideo, dur: number): number {
  if (route.query.fromStart === '1') return 0
  const qPos = Number(route.query.t || 0)
  const historyItem = reelsSession.recentHistory.find((h) => h.id === v.id && h.available)
  const candidate = qPos > 0 ? qPos : Math.max(v.lastPositionSec || 0, historyItem?.position || 0)
  if (candidate > 0 && candidate < dur - 1) return candidate
  return 0
}

function onLoadedMetadata() {
  const el = videoEl.value
  const v = video.value
  if (!el || !v) return
  duration.value = el.duration || v.durationSec || 10
  portrait.value = el.videoHeight > el.videoWidth
  el.playbackRate = playbackRate.value
  el.volume = volume.value
  el.muted = muted.value
  const startPos = getInitialStartPos(v, duration.value)
  if (startPos > 0) {
    el.currentTime = startPos
    currentTime.value = startPos
  }
  el.play()
    .then(() => {
      paused.value = false
    })
    .catch(() => {
      el.muted = true
      muted.value = true
      el.play()
        .then(() => (paused.value = false))
        .catch(() => (paused.value = true))
    })
}

function onTimeUpdate() {
  flushWatchProgress()
  const el = videoEl.value
  if (!el || draggingProgress.value) return
  currentTime.value = el.currentTime
  duration.value = el.duration || video.value?.durationSec || 10
}

function startUpNextCountdown(initial = 5) {
  if (!nextVideo.value || (!hasQueuedNext.value && playedInQueue.has(nextVideo.value.id))) return
  clearUpNextCountdown()
  upNextCountdown.value = initial
  countdownTimer = window.setInterval(() => {
    if (upNextCountdown.value <= 1) {
      playNextEpisode()
    } else {
      upNextCountdown.value -= 1
    }
  }, 1000)
}

function onVideoEnded() {
  if (sleepMode.value === 'end') {
    triggerSleepStop()
    return
  }
  if (looping.value) return
  paused.value = true
  flushWatchProgress(true)
  if (
    autoNext.value &&
    !privacyOpen.value &&
    nextVideo.value &&
    (hasQueuedNext.value || !playedInQueue.has(nextVideo.value.id))
  ) {
    startUpNextCountdown(5)
  }
}

function onPrivacyOpened() {
  if (privacyOpen.value) return
  privacyOpen.value = true
  reasonOpen.value = false
  speedMenuOpen.value = false
  sleepMenuOpen.value = false
  queueOpen.value = false
  momentOpen.value = false
  shareMenuOpen.value = false
  const active = document.activeElement
  returnFocusBeforePrivacy = active instanceof HTMLElement ? active : null
  const el = videoEl.value
  wasPlayingBeforePrivacy = Boolean(el && !el.paused && !el.ended && !videoError.value)
  pausedCountdownByPrivacy = upNextCountdown.value > 0
  if (pausedCountdownByPrivacy) clearUpNextCountdown()
  if (wasPlayingBeforePrivacy && el) {
    flushWatchProgress(true)
    el.pause()
    paused.value = true
  }
}

function onPrivacyClosed() {
  if (!privacyOpen.value) return
  privacyOpen.value = false
  const el = videoEl.value
  const shouldResume = wasPlayingBeforePrivacy
  const shouldResumeCountdown = pausedCountdownByPrivacy
  const targetFocus = returnFocusBeforePrivacy
  wasPlayingBeforePrivacy = false
  pausedCountdownByPrivacy = false
  returnFocusBeforePrivacy = null

  if (shouldResume && el && document.visibilityState === 'visible' && !el.ended && !videoError.value) {
    el.play().then(() => (paused.value = false)).catch(() => {})
  }
  if (
    shouldResumeCountdown &&
    autoNext.value &&
    nextVideo.value &&
    (hasQueuedNext.value || !playedInQueue.has(nextVideo.value.id))
  ) {
    startUpNextCountdown(5)
  }
  if (targetFocus && document.contains(targetFocus)) {
    window.requestAnimationFrame(() => {
      if (!privacyOpen.value && document.contains(targetFocus)) {
        targetFocus.focus({ preventScroll: true })
      }
    })
  }
  // 隐私设置可能已更新，静默刷新侧栏广告与推荐原因状态
  const v = video.value
  if (v) {
    const seq = loadSeq
    void showSidebar(seq,v.category)
  }
}

function togglePlay() {
  clearUpNextCountdown()
  sleepPaused.value = false
  const el = videoEl.value
  if (!el) return
  if (el.paused) {
    el.play().then(() => (paused.value = false)).catch(() => {})
  } else {
    el.pause()
    paused.value = true
    flushWatchProgress(true)
  }
}

function onVideoTap(e: MouseEvent) {
  speedMenuOpen.value = false
  sleepMenuOpen.value = false
  const box = playerBoxEl.value
  if (!box) {
    togglePlay()
    return
  }
  const rect = box.getBoundingClientRect()
  const relX = (e.clientX - rect.left) / Math.max(1, rect.width)
  const side: 'left' | 'right' | 'center' = relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : 'center'
  const now = performance.now()
  if (now - lastTapTime < 280 && side === lastTapSide && side !== 'center') {
    window.clearTimeout(singleTapTimer)
    lastTapTime = 0
    seekBy(side === 'left' ? -5 : 5)
    tapPulse.value = side
    window.clearTimeout(tapPulseTimer)
    tapPulseTimer = window.setTimeout(() => {
      tapPulse.value = ''
    }, 520)
    return
  }
  lastTapTime = now
  lastTapSide = side
  if (side === 'center') {
    togglePlay()
  } else {
    window.clearTimeout(singleTapTimer)
    singleTapTimer = window.setTimeout(() => {
      togglePlay()
    }, 220)
  }
}

function toggleMute() {
  muted.value = !muted.value
  if (!muted.value && volume.value === 0) volume.value = 0.6
  if (videoEl.value) {
    videoEl.value.volume = volume.value
    videoEl.value.muted = muted.value
  }
  persistPlaybackPrefs()
  flashHud(muted.value ? '已静音' : `音量 ${Math.round(volume.value * 100)}%`)
}

function toggleLoop() {
  looping.value = !looping.value
  if (looping.value) clearUpNextCountdown()
  flashHud(looping.value ? '已开启单集循环' : '已关闭循环播放')
}

async function togglePip() {
  const el = videoEl.value as (HTMLVideoElement & {
    requestPictureInPicture?: () => Promise<PictureInPictureWindow>
    disablePictureInPicture?: boolean
  }) | null
  if (!el || !pipSupported.value || el.disablePictureInPicture) {
    notify('当前浏览器不支持画中画模式', 'info')
    return
  }
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture()
    } else if (typeof el.requestPictureInPicture === 'function') {
      await el.requestPictureInPicture()
    }
  } catch {
    notify('进入画中画失败，请先点击播放视频后重试', 'info')
  }
}

function jumpToTimestamp(sec: number) {
  const el = videoEl.value
  if (!el) return
  clearUpNextCountdown()
  const maxDur = duration.value > 0 ? duration.value : el.duration || 0
  const target = maxDur > 0 ? Math.max(0, Math.min(maxDur - 0.1, sec)) : Math.max(0, sec)
  el.currentTime = target
  currentTime.value = target
  el.play().then(() => (paused.value = false)).catch(() => {})
  flashHud(`已跳转至 ${formatClock(target)}`)
  playerBoxEl.value?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' })
}

function insertCurrentTimestamp() {
  const stamp = formatClock(videoEl.value?.currentTime ?? currentTime.value)
  const prefix = commentInput.value.trim() ? `${commentInput.value.trim()} ` : ''
  commentInput.value = `${prefix}${stamp} `
  commentInputEl.value?.focus()
}

function toggleFullscreen() {
  const box = playerBoxEl.value
  if (!box) return
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {})
  } else {
    box.requestFullscreen?.().catch(() => {})
  }
}

function ratioFromClientX(clientX: number): number {
  const track = progressTrackEl.value
  if (!track) return 0
  const rect = track.getBoundingClientRect()
  return Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
}

function seekFromClientX(clientX: number) {
  const el = videoEl.value
  if (!el || !duration.value) return
  const ratio = ratioFromClientX(clientX)
  const target = ratio * duration.value
  currentTime.value = target
  el.currentTime = target
}

function onProgressDown(e: PointerEvent) {
  clearUpNextCountdown()
  sleepPaused.value = false
  draggingProgress.value = true
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  seekFromClientX(e.clientX)
}

function onProgressMove(e: PointerEvent) {
  hoverRatio.value = ratioFromClientX(e.clientX)
  if (draggingProgress.value) seekFromClientX(e.clientX)
}

function onProgressLeave() {
  if (!draggingProgress.value) hoverRatio.value = null
}

function onProgressUp() {
  draggingProgress.value = false
  hoverRatio.value = null
}

async function handleLike() {
  const v = video.value
  if (!v) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后点赞', 'info')
    return
  }
  try {
    const res = await reelsApi.toggleLike(v.id)
    v.liked = res.liked
    v.likeCount = res.likeCount
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleBookmark() {
  const v = video.value
  if (!v) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后收藏', 'info')
    return
  }
  try {
    const res = await reelsApi.toggleBookmark(v.id)
    v.bookmarked = res.bookmarked
    v.bookmarkCount = res.bookmarkCount
    notify(res.bookmarked ? '已加入收藏' : '已取消收藏', 'success')
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleSubscribe() {
  const v = video.value
  if (!v) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后订阅创作者', 'info')
    return
  }
  try {
    const res = await reelsApi.toggleSubscribe(v.id)
    v.subscribed = res.subscribed
    for (const item of related.value) {
      if (item.creatorHandle === v.creatorHandle) item.subscribed = res.subscribed
    }
    notify(res.subscribed ? `已订阅 ${v.creatorName}` : `已取消订阅 ${v.creatorName}`, 'success')
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleHide() {
  const v = video.value
  if (!v) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后反馈偏好', 'info')
    return
  }
  try {
    const res = await reelsApi.toggleHide(v.id)
    if (res.hidden) {
      notify('已标记不感兴趣，将减少此类推荐', 'info', {
        label: '撤销',
        onClick: async () => {
          try {
            await reelsApi.toggleHide(v.id)
            notify('已撤销不感兴趣', 'success')
          } catch (err: any) {
            notify(err.message || '撤销失败', 'error')
          }
        }
      })
    }
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleShare(withTimestamp = false) {
  const v = video.value
  if (!v) return
  shareMenuOpen.value = false
  try {
    if (withTimestamp) {
      const sec = Math.max(0, Math.floor(videoEl.value?.currentTime ?? currentTime.value))
      const url = new URL(location.href)
      url.hash = sec > 0 ? `/watch/${v.id}?t=${sec}` : `/watch/${v.id}`
      await navigator.clipboard.writeText(url.href)
      notify(sec > 0 ? `已复制 ${formatClock(sec)} 时间点链接` : '已复制播放链接', 'success')
    } else {
      await copyWatchLink(v.id)
      notify('已复制播放链接', 'success')
    }
  } catch {
    notify('浏览器未允许复制，请在播放页复制地址栏链接', 'error')
  }
}

async function postComment() {
  const v = video.value
  if (!v || !commentInput.value.trim()) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后发表评论', 'info')
    return
  }
  commentBusy.value = true
  try {
    const c = await reelsApi.addComment(v.id, commentInput.value.trim(), reelsSession.me.username || '观众')
    comments.value = [c, ...comments.value]
    v.commentCount += 1
    commentInput.value = ''
    notify('评论已发表', 'success')
  } catch (e: any) {
    notify(e.message || '发表失败', 'error')
  } finally {
    commentBusy.value = false
  }
}

function onVisibilityChange() {
  const el = videoEl.value
  if (!el) return
  if (document.visibilityState !== 'visible') {
    flushWatchProgress(true)
    if(document.pictureInPictureElement===el)return
    el.pause()
    paused.value = true
  }
}

function onDocClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null
  if (speedMenuOpen.value && !target?.closest('.speed-picker')) {
    speedMenuOpen.value = false
  }
  if (sleepMenuOpen.value && !target?.closest('.sleep-picker')) {
    sleepMenuOpen.value = false
  }
  if (shareMenuOpen.value && !target?.closest('.share-picker')) {
    shareMenuOpen.value = false
  }
  if (reasonOpen.value && !target?.closest('.reason-wrap')) {
    reasonOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', shortcut)
  window.addEventListener('privacy-opened', onPrivacyOpened)
  window.addEventListener('open-privacy', onPrivacyOpened)
  window.addEventListener('privacy-closed', onPrivacyClosed)
  document.addEventListener('visibilitychange', onVisibilityChange)
  document.addEventListener('click', onDocClick)
  if (reelsSession.loaded) loadWatchPage()
})

watch(
  () => [route.params.id, route.query.t, route.query.fromStart, reelsSession.loaded, reelsSession.me.id],
  ([, , , loaded]) => {
    if (loaded) {
      flushWatchProgress(true)
      loadWatchPage()
    }
  }
)

onBeforeUnmount(() => {
  clearUpNextCountdown()
  clearSleepInterval()
  window.clearTimeout(hudTimer)
  window.clearTimeout(singleTapTimer)
  window.clearTimeout(tapPulseTimer)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('privacy-opened', onPrivacyOpened)
  window.removeEventListener('open-privacy', onPrivacyOpened)
  window.removeEventListener('privacy-closed', onPrivacyClosed)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  document.removeEventListener('click', onDocClick)
  flushWatchProgress(true)
})
</script>

<template>
  <div :class="['watch-page', { theater }]">
    <div class="watch-nav">
      <button
        type="button"
        class="btn btn-glass btn-sm"
        @click="router.options.history.state.back ? router.back() : router.push('/')"
      >
        <ReelIcon name="arrow-left" :size="14" />
        <span>返回</span>
      </button>
      <div class="nav-right">
        <button
          type="button"
          data-testid="moment-open"
          :class="['btn btn-glass btn-sm moment-nav-btn', { active: momentOpen || momentsState.items.length > 0 }]"
          :aria-expanded="momentOpen"
          aria-label="时间点书签"
          title="时间点书签 (B / Shift+B 快速标记)"
          @click="toggleMomentPanel"
        >
          <ReelIcon name="bookmark" :size="14" />
          <span>书签</span>
          <span v-if="momentsState.items.length > 0" class="m-badge">{{ momentsState.items.length }}</span>
        </button>
        <button
          type="button"
          data-testid="queue-open"
          :class="['btn btn-glass btn-sm queue-nav-btn', { active: queueOpen || playQueueState.items.length > 0 }]"
          :aria-expanded="queueOpen"
          aria-label="播放队列"
          title="播放队列 (Q)"
          @click="toggleQueuePanel"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 6h12M4 12h12M4 18h8" />
            <path d="m17 15 4 2.5-4 2.5v-5Z" fill="currentColor" stroke="none" />
          </svg>
          <span>队列</span>
          <span v-if="playQueueState.items.length > 0" class="q-badge">{{ playQueueState.items.length }}</span>
        </button>
        <button
          type="button"
          class="btn btn-glass btn-sm privacy-shortcut"
          aria-label="隐私与推荐设置"
          title="隐私与推荐设置"
          @click="openPrivacyPanel"
        >
          <ReelIcon name="shield" :size="14" />
          <span>隐私设置</span>
        </button>
        <button
          type="button"
          class="btn btn-glass btn-sm kbd-btn"
          title="播放器快捷键 (?)"
          @click="kbdHelpOpen = !kbdHelpOpen"
        >
          <ReelIcon name="keyboard" :size="14" />
          <span>快捷键</span>
        </button>
        <router-link v-if="video" :to="`/shorts?id=${video.id}`" class="btn btn-glass btn-sm" aria-label="沉浸竖屏" title="沉浸竖屏">
          <ReelIcon name="film" :size="14" />
          <span class="shorts-label">沉浸竖屏</span>
        </router-link>
      </div>
    </div>

    <div v-if="loading" class="state-card">正在加载视频内容…</div>

    <div v-else-if="errorMsg || !video" class="state-card">
      <ReelIcon name="alert" :size="28" />
      <h2>{{ errorMsg || '视频不可用' }}</h2>
      <p>该作品可能已被作者下架、撤回或尚未通过审核。</p>
      <router-link to="/" class="btn btn-rose">回到发现首页</router-link>
    </div>

    <div v-else class="watch-layout">
      <!-- Left Main Column -->
      <section class="watch-main">
        <div ref="playerBoxEl" :class="['player-box', { portrait }]">
          <img v-if="portrait" :src="video.posterUrl" alt="" class="ambient" />
          <video
            ref="videoEl"
            :key="video.id"
            :src="video.videoUrl"
            :poster="video.posterUrl"
            class="watch-video"
            playsinline
            :loop="looping && sleepMode !== 'end'"
            :muted="muted"
            @play="paused = false; sleepPaused = false; clearUpNextCountdown()"
            @pause="paused = true; clock.stop()"
            @enterpictureinpicture="inPip = true"
            @leavepictureinpicture="inPip = false; onVisibilityChange()"
            @click="onVideoTap"
            @loadedmetadata="onLoadedMetadata"
            @playing="clock.start"
            @waiting="clock.stop"
            @seeking="clock.stop(); currentTime = videoEl?.currentTime ?? currentTime"
            @timeupdate="onTimeUpdate"
            @ended="onVideoEnded"
            @error="videoError = true"
          >
            <track
              v-if="video.videoUrl.includes('/studio/media/')"
              kind="captions"
              label="中文"
              srclang="zh"
              :src="'/reels/api/local/studio/captions/' + video.id"
              default
              @load="placeCaptions($event, 75); captions = true"
            />
          </video>

          <!-- Instant HUD Feedback -->
          <div v-if="hudText" class="hud-toast" aria-live="polite">{{ hudText }}</div>

          <!-- Mobile Double-Tap Seek Pulse -->
          <div v-if="tapPulse" :class="['tap-pulse', tapPulse]" aria-hidden="true">
            {{ tapPulse === 'left' ? '-5s' : '+5s' }}
          </div>

          <!-- Picture-in-Picture Active Indicator -->
          <div v-if="inPip" class="pip-banner">
            <span>正在浏览器画中画窗口播放</span>
            <button type="button" class="btn btn-glass btn-sm" @click="togglePip">回到页面播放</button>
          </div>

          <!-- Video Error State -->
          <div v-if="videoError" class="player-err" role="alert">
            <ReelIcon name="alert" :size="24" />
            <p>视频播放受阻，可重试或切换下一条视频</p>
            <div class="err-acts">
              <button type="button" class="btn btn-rose btn-sm" @click="videoError = false; videoEl?.load()">
                重新加载
              </button>
              <button v-if="nextVideo" type="button" class="btn btn-glass btn-sm" @click="playNextEpisode">
                跳播下一集
              </button>
              <router-link to="/" class="btn btn-outline btn-sm">返回发现</router-link>
            </div>
          </div>

          <!-- Sleep Timer Triggered Overlay -->
          <div v-else-if="sleepPaused" class="upnext-overlay sleep-overlay" role="status" aria-live="polite">
            <div class="upnext-card sleep-card">
              <div class="sleep-card-head">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" />
                </svg>
                <strong>睡眠定时已暂停播放</strong>
              </div>
              <p class="sleep-card-desc">已为你停止播放与自动连播，晚安好梦。</p>
              <div class="upnext-acts">
                <button type="button" class="btn btn-rose btn-sm" @click="extendSleepAndPlay(10)">
                  <span>延长 10 分钟</span>
                </button>
                <button type="button" class="btn btn-glass btn-sm" @click="resumeFromSleep">
                  <ReelIcon name="play" :size="13" />
                  <span>继续播放</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Auto-Next Continuous Playback Countdown Overlay -->
          <div
            v-else-if="upNextCountdown > 0 && nextVideo"
            data-testid="upnext-overlay"
            class="upnext-overlay"
            role="region"
            aria-label="即将自动连播"
            aria-live="polite"
          >
            <div class="upnext-card">
              <span class="upnext-kicker">{{ hasQueuedNext ? '即将播放队列下一条' : '即将自动连播' }} · {{ upNextCountdown }}s</span>
              <div class="upnext-bar" aria-hidden="true">
                <span class="upnext-bar-fill" :style="{ width: `${Math.max(0, (upNextCountdown / UPNEXT_TOTAL_SEC) * 100)}%` }"></span>
              </div>
              <div class="upnext-preview">
                <div class="upnext-thumb">
                  <CoverImage :src="nextVideo.posterUrl" :alt="nextVideo.title" />
                </div>
                <div class="upnext-info">
                  <strong>{{ nextVideo.title }}</strong>
                  <span>{{ nextVideo.creatorName }} · {{ formatClock(nextVideo.durationSec) }}</span>
                </div>
              </div>
              <div class="upnext-acts">
                <button type="button" data-testid="upnext-now" class="btn btn-rose btn-sm" @click="playNextEpisode">
                  <ReelIcon name="play" :size="13" />
                  <span>立即播放下一集</span>
                </button>
                <button type="button" class="btn btn-glass btn-sm" @click="replayCurrent">
                  <ReelIcon name="refresh" :size="13" />
                  <span>重播当前</span>
                </button>
                <button type="button" data-testid="upnext-cancel" class="btn btn-outline btn-sm" @click="cancelUpNextCountdown">
                  取消
                </button>
              </div>
            </div>
          </div>

          <!-- Center Play Button -->
          <button
            v-else-if="paused"
            type="button"
            class="center-play"
            aria-label="播放"
            @click="togglePlay"
          >
            <ReelIcon name="play" :size="28" />
          </button>

          <!-- Custom Control Bar -->
          <div class="player-controls">
            <div
              ref="progressTrackEl"
              class="p-scrub"
              role="slider"
              tabindex="0"
              aria-label="播放进度"
              :aria-valuemin="0"
              :aria-valuemax="Math.round(duration)"
              :aria-valuenow="Math.round(currentTime)"
              @keydown.left.stop.prevent="seekBy(-5)"
              @keydown.right.stop.prevent="seekBy(5)"
              @keydown.home.stop.prevent="seekToEdge('start')"
              @keydown.end.stop.prevent="seekToEdge('end')"
              @pointerdown="onProgressDown"
              @pointermove="onProgressMove"
              @pointerup="onProgressUp"
              @pointercancel="onProgressUp"
              @pointerleave="onProgressLeave"
            >
              <span
                v-if="hoverRatio !== null"
                class="hover-tip"
                :style="{ left: `${Math.min(96, Math.max(4, hoverRatio * 100))}%` }"
              >
                {{ hoverClock }}
              </span>
              <div class="p-track">
                <div class="p-fill" :style="{ width: progressPercent + '%' }">
                  <span class="p-dot"></span>
                </div>
                <span
                  v-for="m in momentsState.items"
                  :key="m.id"
                  class="moment-pin"
                  aria-hidden="true"
                  :style="{ left: `${Math.min(99, Math.max(1, (m.sec / Math.max(1, duration)) * 100))}%` }"
                ></span>
              </div>
            </div>

            <div class="ctrl-row">
              <div class="ctrl-left">
                <button
                  type="button"
                  class="c-btn"
                  :aria-label="paused ? '播放' : '暂停'"
                  :title="paused ? '播放 (Space / K)' : '暂停 (Space / K)'"
                  @click="togglePlay"
                >
                  <ReelIcon :name="paused ? 'play' : 'pause'" :size="16" />
                </button>
                <router-link
                  v-if="nextVideo"
                  class="c-btn skip"
                  aria-label="播放下一条"
                  title="播放下一集 (Shift+N)"
                  :to="'/watch/' + nextVideo.id"
                >
                  <ReelIcon name="skip-next" :size="16" />
                </router-link>
                <div class="vol-wrap">
                  <button
                    type="button"
                    class="c-btn"
                    :aria-label="muted ? '开启声音' : '静音'"
                    title="静音开关 (M)"
                    @click="toggleMute"
                  >
                    <ReelIcon :name="muted ? 'volume-off' : 'volume-on'" :size="16" />
                  </button>
                  <input
                    type="range"
                    class="vol-slider"
                    min="0"
                    max="1"
                    step="0.05"
                    aria-label="调节音量"
                    :value="muted ? 0 : volume"
                    @input="setVolumeLevel(Number(($event.target as HTMLInputElement).value))"
                  />
                </div>
                <span class="c-time">{{ formatClock(currentTime) }} / {{ formatClock(duration) }}</span>
              </div>

              <div class="ctrl-right">
                <button
                  v-if="captions"
                  type="button"
                  :class="['c-speed', { active: captionsOn }]"
                  :aria-pressed="captionsOn"
                  title="切换字幕 (C)"
                  @click="toggleCaptions"
                >
                  字幕
                </button>

                <!-- Interactive Speed Popover -->
                <div class="speed-picker">
                  <button
                    type="button"
                    class="c-speed"
                    title="播放倍速 (S / < / >)"
                    :aria-expanded="speedMenuOpen"
                    @click.stop="sleepMenuOpen = false; speedMenuOpen = !speedMenuOpen"
                  >
                    {{ playbackRate }}x
                  </button>
                  <div v-if="speedMenuOpen" class="speed-menu" role="menu" aria-label="选择倍速">
                    <button
                      v-for="r in speedOptions"
                      :key="r"
                      type="button"
                      role="menuitemradio"
                      :aria-checked="playbackRate === r"
                      :class="['sp-opt', { active: playbackRate === r }]"
                      @click="setSpeed(r)"
                    >
                      <span>{{ r }}x</span>
                      <ReelIcon v-if="playbackRate === r" name="check" :size="13" />
                    </button>
                  </div>
                </div>

                <SleepTimerMenu
                  :mode="sleepMode"
                  :remaining-sec="sleepRemainingSec"
                  :selected-minutes="sleepSelectedMinutes"
                  :open="sleepMenuOpen"
                  @toggle="speedMenuOpen = false; sleepMenuOpen = !sleepMenuOpen"
                  @select="setSleepTimer"
                />

                <button
                  type="button"
                  :class="['c-btn', { active: looping }]"
                  :aria-pressed="looping"
                  :aria-label="looping ? '关闭循环播放' : '开启循环播放'"
                  title="循环播放 (R)"
                  @click="toggleLoop"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M17 2l4 4-4 4" />
                    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                    <path d="M7 22l-4-4 4-4" />
                    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                  </svg>
                </button>

                <button
                  v-if="pipSupported"
                  type="button"
                  :class="['c-btn pip-control', { active: inPip }]"
                  :aria-pressed="inPip"
                  aria-label="画中画"
                  title="浏览器画中画 (P)"
                  @click="togglePip"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="14" rx="2" />
                    <rect x="12" y="10.5" width="7" height="5.5" rx="1" fill="currentColor" />
                  </svg>
                </button>

                <button
                  type="button"
                  class="c-btn theater-control"
                  title="影院模式 (T)"
                  aria-label="影院模式"
                  :aria-pressed="theater"
                  @click="theater = !theater"
                >
                  <ReelIcon name="theater" :size="18" />
                </button>
                <button
                  type="button"
                  class="c-btn"
                  aria-label="全屏"
                  title="全屏 (F)"
                  @click="toggleFullscreen"
                >
                  <ReelIcon name="maximize" :size="15" />
                </button>
              </div>
            </div>
          </div>

          <!-- Keyboard Shortcuts Popover inside Player -->
          <div
            v-if="kbdHelpOpen"
            class="watch-kbd-overlay"
            role="dialog"
            aria-label="播放器快捷键说明"
            @click.self="kbdHelpOpen = false"
          >
            <div class="watch-kbd-dialog">
              <div class="kbd-head">
                <strong>播放器快捷键</strong>
                <button type="button" class="kbd-close" aria-label="关闭" @click="kbdHelpOpen = false">
                  <ReelIcon name="close" :size="15" />
                </button>
              </div>
              <div class="kbd-grid">
                <div><kbd>Space</kbd> / <kbd>K</kbd><span>播放 / 暂停</span></div>
                <div><kbd>←</kbd> / <kbd>→</kbd><span>快退 / 快进 5 秒</span></div>
                <div><kbd>J</kbd> / <kbd>L</kbd><span>快退 / 快进 10 秒</span></div>
                <div><kbd>↑</kbd> / <kbd>↓</kbd><span>音量加减 10%</span></div>
                <div><kbd>S</kbd> / <kbd>&lt;</kbd> <kbd>&gt;</kbd><span>切换倍速</span></div>
                <div><kbd>Shift+N</kbd><span>播放下一集</span></div>
                <div><kbd>M</kbd> / <kbd>F</kbd> / <kbd>T</kbd><span>静音 / 全屏 / 影院</span></div>
                <div><kbd>R</kbd> / <kbd>P</kbd><span>循环播放 / 画中画</span></div>
                <div><kbd>Z</kbd> / <kbd>Shift+Z</kbd><span>睡眠定时 / 关闭</span></div>
                <div><kbd>Q</kbd><span>打开 / 关闭播放队列</span></div>
                <div><kbd>B</kbd> / <kbd>Shift+B</kbd><span>时间点书签 / 快速标记</span></div>
                <div><kbd>A</kbd><span>自动连播开关</span></div>
                <div><kbd>0</kbd> – <kbd>9</kbd><span>跳转进度 0%–90%</span></div>
              </div>
              <p class="kbd-tip">手机端双击画面左侧/右侧可快速快退或快进 5 秒。</p>
            </div>
          </div>
        </div>

        <!-- Quick Playback Utility & Preference Bar (mobile-friendly above the fold) -->
        <div class="quick-play-bar" role="region" aria-label="快捷播放控制与偏好">
          <div class="qpb-group">
            <button
              type="button"
              data-testid="seek-back-10"
              class="qpb-btn"
              title="快退 10 秒 (J)"
              aria-label="快退 10 秒"
              @click="seekBy(-10)"
            >
              -10s
            </button>
            <button
              type="button"
              data-testid="seek-fwd-10"
              class="qpb-btn"
              title="快进 10 秒 (L)"
              aria-label="快进 10 秒"
              @click="seekBy(10)"
            >
              +10s
            </button>
            <button
              type="button"
              data-testid="autonext-toggle"
              role="switch"
              :aria-checked="autoNext"
              :class="['qpb-switch', { on: autoNext }]"
              title="连续播放开关 (A)"
              @click="toggleAutoNext"
            >
              <span class="qpb-dot" aria-hidden="true"></span>
              <span>自动连播：{{ autoNext ? '开' : '关' }}</span>
            </button>
          </div>
          <div class="qpb-meta">
            <span v-if="playbackRate !== 1" class="qpb-tag">{{ playbackRate }}x 倍速</span>
            <span v-if="looping" class="qpb-tag">单集循环</span>
            <button
              v-if="hasCustomPrefs"
              type="button"
              data-testid="prefs-reset"
              class="qpb-reset"
              @click="resetPlaybackPrefs"
            >
              恢复默认
            </button>
          </div>
        </div>

        <div
          v-if="prefsStorageFallback"
          data-testid="prefs-fallback-note"
          class="prefs-fallback"
          role="status"
          aria-live="polite"
        >
          <ReelIcon name="alert" :size="14" />
          <span>本机存储受限，当前倍速与连播偏好仅在本次浏览会话生效。</span>
        </div>

        <!-- Video Info & Interactions -->
        <div class="info-card">
          <div class="meta-badges">
            <span class="cat-tag">{{ CAT_LABELS[video.category] || video.category }}</span>
            <div v-if="video.reason" class="reason-wrap">
              <button
                type="button"
                class="reason-pill"
                :aria-expanded="reasonOpen"
                title="查看推荐原因与偏好设置"
                @click.stop="reasonOpen = !reasonOpen"
              >
                <ReelIcon name="sparkles" :size="11" />
                <span>{{ video.reason }}</span>
              </button>
              <div v-if="reasonOpen" class="reason-pop" role="region" aria-label="推荐原因说明">
                <strong>推荐依据：{{ video.reason }}</strong>
                <p>
                  {{
                    video.reason.includes('订阅')
                      ? '你已订阅该创作者频道，系统优先展示其公开作品。'
                      : video.reason.includes('兴趣')
                        ? '依据你在本站的观看、点赞或收藏记录为你推荐，可在历史页或隐私设置随时关闭个性化。'
                        : '当前按全站内容质量与时效推荐，未依赖个人隐私档案。'
                  }}
                </p>
                <div class="rp-acts">
                  <button type="button" class="btn btn-glass btn-sm" @click="reasonOpen = false; openPrivacyPanel()">
                    <ReelIcon name="shield" :size="13" />
                    <span>隐私与推荐设置</span>
                  </button>
                  <button type="button" class="btn btn-outline btn-sm" @click="reasonOpen = false; handleHide()">
                    <ReelIcon name="eye-off" :size="13" />
                    <span>减少此类推荐</span>
                  </button>
                </div>
              </div>
            </div>
            <span class="view-stat">{{ video.viewCount }} 次播放</span>
            <span v-if="video.createdAt" class="view-stat">· {{ video.createdAt.slice(0, 10) }}</span>
          </div>

          <h1 class="watch-title">{{ video.title }}</h1>

          <div class="creator-bar">
            <div class="creator-info">
              <router-link :to="channelPath(video.creatorHandle)" class="creator-link-wrap">
                <ChannelMark :category="video.category" :name="video.creatorName" />
                <div>
                  <div class="cr-name">{{ video.creatorName }}</div>
                  <div class="cr-handle">{{ video.creatorHandle }}</div>
                </div>
              </router-link>
              <button
                type="button"
                :class="['btn btn-sm', video.subscribed ? 'btn-glass' : 'btn-rose']"
                @click="handleSubscribe"
              >
                <ReelIcon :name="video.subscribed ? 'check' : 'bell'" :size="14" />
                <span>{{ video.subscribed ? '已订阅' : '订阅创作者' }}</span>
              </button>
              <router-link :to="channelPath(video.creatorHandle)" class="btn btn-glass btn-sm">
                进入频道
              </router-link>
            </div>

            <div class="action-bar">
              <WatchLater :video="video" class="later-button" label />
              <button
                type="button"
                :class="['act-chip', { active: video.liked }]"
                aria-label="点赞"
                @click="handleLike"
              >
                <ReelIcon :name="video.liked ? 'heart-fill' : 'heart'" :size="15" />
                <span>{{ video.likeCount }}</span>
              </button>
              <button
                type="button"
                :class="['act-chip', { saved: video.bookmarked }]"
                aria-label="收藏"
                @click="handleBookmark"
              >
                <ReelIcon :name="video.bookmarked ? 'bookmark-fill' : 'bookmark'" :size="15" />
                <span>{{ video.bookmarkCount }}</span>
              </button>
              <div class="share-picker">
                <button
                  type="button"
                  class="act-chip"
                  :aria-expanded="shareMenuOpen"
                  @click.stop="shareMenuOpen = !shareMenuOpen"
                >
                  <ReelIcon name="share" :size="15" />
                  <span>分享</span>
                </button>
                <div v-if="shareMenuOpen" class="share-menu" role="menu" aria-label="分享方式">
                  <button type="button" role="menuitem" class="sh-opt" @click="handleShare(false)">
                    <ReelIcon name="share" :size="14" />
                    <span>复制播放链接</span>
                  </button>
                  <button type="button" role="menuitem" class="sh-opt" @click="handleShare(true)">
                    <ReelIcon name="clock" :size="14" />
                    <span>从当前时间分享 ({{ formatClock(currentTime) }})</span>
                  </button>
                </div>
              </div>
              <button type="button" class="act-chip" @click="handleHide">
                <ReelIcon name="eye-off" :size="15" />
                <span>不感兴趣</span>
              </button>
              <ReportVideo :key="video.id" :video="video" />
            </div>
          </div>

          <p :class="['watch-desc', { collapsed: !expanded }]">{{ video.description }}</p>
          <button
            v-if="video.description.length > 70"
            type="button"
            class="btn btn-glass btn-sm expand-btn"
            @click="expanded = !expanded"
          >
            {{ expanded ? '收起简介' : '展开简介' }}
          </button>

          <div v-if="video.tagList && video.tagList.length > 0" class="tag-row">
            <router-link
              v-for="t in video.tagList"
              :key="t"
              :to="{ path: '/', query: { q: t } }"
              class="tag-pill"
            >
              # {{ t }}
            </router-link>
          </div>
        </div>

        <!-- Comments Section -->
        <section class="comments-card">
          <div class="cmt-head-row">
            <h3>评论讨论 ({{ video.commentCount }})</h3>
            <span class="cmt-ts-hint">支持在评论中输入如 00:05 的时间点并点击直达</span>
          </div>
          <form class="cmt-form" @submit.prevent="postComment">
            <div class="cmt-input-wrap">
              <input
                ref="commentInputEl"
                v-model="commentInput"
                class="input"
                placeholder="写下你的观后感或带上当前时间点讨论…"
              />
              <button
                type="button"
                class="ts-insert-btn"
                title="插入当前播放时间点"
                @click="insertCurrentTimestamp"
              >
                <ReelIcon name="clock" :size="13" />
                <span>{{ formatClock(currentTime) }}</span>
              </button>
            </div>
            <button type="submit" class="btn btn-rose" :disabled="commentBusy">发表评论</button>
          </form>

          <div v-if="comments.length === 0" class="cmt-empty">暂无评论，欢迎成为第一位留言者。</div>
          <div v-else class="cmt-list">
            <div v-for="c in comments" :key="c.id" class="cmt-item">
              <div class="cmt-meta">
                <strong>{{ c.authorName }}</strong>
                <span>{{ c.createdAt }}</span>
              </div>
              <p><CommentContent :text="c.content" :duration="duration" @seek="jumpToTimestamp" /></p>
            </div>
          </div>
        </section>
      </section>

      <!-- Right Sidebar: Moment Bookmarks + Play Queue + Up-Next Related Recommendations + Optional Ad -->
      <aside class="watch-side">
        <MomentBookmarksPanel
          :key="momentsState.accountKey + ':' + videoId"
          :items="momentsState.items"
          :open="momentOpen"
          :current-time="currentTime"
          :duration="duration"
          :history-paused="reelsSession.historyPaused"
          :account-label="momentAccountLabel"
          @close="momentOpen = false"
          @add="handleAddMoment"
          @update="handleUpdateMoment"
          @seek="handleSeekMoment"
          @remove="handleRemoveMoment"
          @clear="handleClearMoments"
          @open-privacy="momentOpen = false; openPrivacyPanel()"
        />

        <PlayQueuePanel
          :items="playQueueState.items"
          :open="queueOpen"
          @close="queueOpen = false"
          @play="playFromQueue"
          @promote="handlePromoteQueue"
          @remove="handleRemoveFromQueue"
          @clear="handleClearQueue"
          @play-next="playNextEpisode"
        />

        <div class="related-box">
          <div class="rel-head">
            <h3>接下来播放</h3>
            <label class="play-next">
              <input v-model="autoNext" type="checkbox" />
              <span>自动连播</span>
            </label>
          </div>

          <div v-if="related.length === 0" class="rel-empty">暂无更多相关推荐</div>
          <div v-else class="rel-list">
            <div
              v-for="(item, idx) in related.slice(0, 3)"
              :key="item.id"
              :class="['rel-card-row', { 'is-next': idx === 0 && !hasQueuedNext }]"
            >
              <router-link :to="`/watch/${item.id}`" class="rel-item">
                <div class="rel-thumb">
                  <CoverImage :src="item.posterUrl" :alt="item.title" />
                  <span v-if="idx === 0 && !hasQueuedNext" class="next-badge">下一集</span>
                  <span class="rel-dur">{{ formatClock(item.durationSec) }}</span>
                </div>
                <div class="rel-meta">
                  <div class="rel-title">{{ item.title }}</div>
                  <div class="rel-creator">{{ item.creatorName }}</div>
                  <span v-if="item.reason" class="rel-reason">{{ item.reason }}</span>
                </div>
              </router-link>
              <button
                type="button"
                data-testid="queue-add"
                :class="['q-add-btn', { added: isInQueue(item.id) }]"
                :aria-pressed="isInQueue(item.id)"
                :aria-label="isInQueue(item.id) ? `已在播放队列：${item.title}` : `加入播放队列：${item.title}`"
                :title="isInQueue(item.id) ? '已在播放队列' : '加入播放队列'"
                @click="addRelatedToQueue(item)"
              >
                <ReelIcon :name="isInQueue(item.id) ? 'check' : 'plus'" :size="14" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="sidebarWeb" class="adpulse-ad" data-slot="REELS_CARD" :data-site="sidebarWeb.site" :data-category="sidebarWeb.category"></div>
        <div v-else-if="sidebarAd" class="side-ad-wrap">
          <ReelAdCard :ad="sidebarAd" :active="true" :compact="true" @skip="sidebarAd = null" />
        </div>

        <div v-if="related.length > 3" class="rel-list">
          <div v-for="item in related.slice(3)" :key="item.id" class="rel-card-row">
            <router-link :to="'/watch/' + item.id" class="rel-item">
              <div class="rel-thumb">
                <CoverImage :src="item.posterUrl" :alt="item.title" />
                <span class="rel-dur">{{ formatClock(item.durationSec) }}</span>
              </div>
              <div class="rel-meta">
                <div class="rel-title">{{ item.title }}</div>
                <div class="rel-creator">{{ item.creatorName }}</div>
              </div>
            </router-link>
            <button
              type="button"
              data-testid="queue-add"
              :class="['q-add-btn', { added: isInQueue(item.id) }]"
              :aria-pressed="isInQueue(item.id)"
              :aria-label="isInQueue(item.id) ? `已在播放队列：${item.title}` : `加入播放队列：${item.title}`"
              :title="isInQueue(item.id) ? '已在播放队列' : '加入播放队列'"
              @click="addRelatedToQueue(item)"
            >
              <ReelIcon :name="isInQueue(item.id) ? 'check' : 'plus'" :size="14" />
            </button>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.watch-page {
  max-width: 1460px;
  margin: 0 auto;
  padding: 18px 26px 48px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.watch-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.nav-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.queue-nav-btn.active {
  border-color: rgba(250, 64, 89, 0.45);
  background: rgba(250, 64, 89, 0.16);
  color: #ffd5dc;
}
.moment-nav-btn.active {
  border-color: rgba(45, 212, 191, 0.45);
  background: rgba(45, 212, 191, 0.16);
  color: #99f6e4;
}
.q-badge,
.m-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--rose);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  display: inline-grid;
  place-items: center;
  line-height: 1;
}
.m-badge {
  background: #0d9488;
}
.moment-pin {
  position: absolute;
  top: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #5eead4;
  box-shadow: 0 0 0 1.5px rgba(8, 9, 14, 0.9);
  transform: translate(-50%, -50%);
  pointer-events: none;
  z-index: 2;
}

.state-card {
  padding: 64px 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-2);
}

.watch-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(295px, 31%);
  gap: 24px;
  align-items: start;
}
.theater .watch-layout {
  grid-template-columns: minmax(0, 1fr);
}

.watch-main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.player-box {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 70vh;
  background: #000;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid var(--border);
}
.player-box.portrait {
  height: clamp(420px, 62vh, 690px);
  aspect-ratio: auto;
}
.theater .player-box {
  height: 76vh;
  max-height: 76vh;
  aspect-ratio: auto;
}
.player-box:fullscreen {
  border: 0;
  border-radius: 0;
  max-height: none;
  height: 100%;
  width: 100%;
}
.ambient {
  position: absolute;
  inset: -10%;
  width: 120%;
  max-width: none;
  height: 120%;
  object-fit: cover;
  filter: blur(34px) brightness(0.55) saturate(1.35);
}
.watch-video {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: transparent;
  cursor: pointer;
}
.watch-video::cue {
  background: #08090dbf;
  color: white;
  font-size: 80%;
}

.hud-toast {
  position: absolute;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(10, 11, 16, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  pointer-events: none;
  backdrop-filter: blur(8px);
}

.player-err {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: rgba(8, 9, 12, 0.85);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-2);
}

/* Auto-Next Countdown Overlay */
.upnext-overlay {
  position: absolute;
  inset: 0;
  z-index: 7;
  background: rgba(8, 9, 14, 0.78);
  backdrop-filter: blur(10px);
  display: grid;
  place-items: center;
  padding: 16px;
}
.upnext-card {
  width: min(440px, 100%);
  background: rgba(23, 24, 30, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 16px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.upnext-kicker {
  font-size: 12.5px;
  font-weight: 700;
  color: #ff8896;
}
.upnext-bar {
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
}
.upnext-bar-fill {
  display: block;
  height: 100%;
  background: var(--rose);
  transition: width 0.9s linear;
}
.err-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}
.quick-play-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--border);
}
.qpb-group,
.qpb-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.qpb-btn,
.qpb-switch,
.qpb-reset {
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.06);
  color: #e4e6ed;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.qpb-btn:hover,
.qpb-switch:hover,
.qpb-reset:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.qpb-switch.on {
  border-color: rgba(250, 64, 89, 0.45);
  background: rgba(250, 64, 89, 0.16);
  color: #ffd5dc;
}
.qpb-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #71717a;
}
.qpb-switch.on .qpb-dot {
  background: var(--rose);
}
.qpb-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.14);
  color: #5eead4;
  font-size: 11.5px;
  font-weight: 600;
}
.qpb-reset {
  background: transparent;
  color: var(--text-2);
}
.qpb-btn:focus-visible,
.qpb-switch:focus-visible,
.qpb-reset:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}
.prefs-fallback {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.36);
  color: #fde68a;
  font-size: 12px;
}
.upnext-preview {
  display: grid;
  grid-template-columns: 120px 1fr;
  gap: 12px;
  align-items: center;
}
.upnext-thumb {
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
}
.upnext-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.upnext-info strong {
  font-size: 14px;
  line-height: 1.38;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.upnext-info span {
  font-size: 12px;
  color: var(--text-2);
}
.upnext-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.center-play {
  position: absolute;
  left: 50%;
  top: 47%;
  z-index: 4;
  transform: translate(-50%, -50%);
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: rgba(8, 9, 12, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.25);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.player-controls {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 5;
  padding: 22px 14px 10px;
  background: linear-gradient(180deg, transparent 0%, rgba(8, 9, 12, 0.9) 100%);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.p-scrub {
  position: relative;
  padding: 7px 0;
  cursor: pointer;
  touch-action: none;
}
.hover-tip {
  position: absolute;
  bottom: 20px;
  transform: translateX(-50%);
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.p-track {
  position: relative;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
  transition: height 0.14s ease;
}
.p-scrub:hover .p-track {
  height: 6px;
}
.p-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--rose);
  position: relative;
}
.p-dot {
  position: absolute;
  right: -5px;
  top: 50%;
  transform: translateY(-50%);
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
}
.ctrl-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.ctrl-left,
.ctrl-right {
  display: flex;
  align-items: center;
  gap: 7px;
}
.vol-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.vol-slider {
  width: 68px;
  accent-color: var(--rose);
  cursor: pointer;
}
.c-btn,
.c-speed {
  height: 30px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.11);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.c-btn:hover,
.c-speed:hover {
  background: rgba(255, 255, 255, 0.2);
}
.c-btn {
  width: 32px;
}
.c-speed {
  padding: 0 9px;
  font-size: 12px;
  font-weight: 700;
}
.c-btn.active,
.c-speed.active {
  background: rgba(250, 64, 89, 0.28);
  color: #ffd5dc;
}
.tap-pulse {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 6;
  padding: 10px 16px;
  border-radius: 999px;
  background: rgba(8, 9, 14, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  pointer-events: none;
  backdrop-filter: blur(8px);
}
.tap-pulse.left {
  left: 12%;
}
.tap-pulse.right {
  right: 12%;
}
.pip-banner {
  position: absolute;
  inset: 0;
  z-index: 6;
  background: rgba(12, 13, 18, 0.82);
  backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #e4e4ec;
  font-size: 14px;
  font-weight: 600;
}
.share-picker {
  position: relative;
}
.share-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 210px;
  padding: 5px;
  border-radius: 12px;
  background: #171820;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 25;
}
.sh-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: #e4e4ec;
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
.sh-opt:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.cmt-head-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.cmt-ts-hint {
  font-size: 12px;
  color: var(--text-3);
}
.cmt-input-wrap {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
}
.ts-insert-btn {
  position: absolute;
  right: 7px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid rgba(45, 212, 191, 0.34);
  background: rgba(45, 212, 191, 0.12);
  color: #5eead4;
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.ts-insert-btn:hover {
  background: rgba(45, 212, 191, 0.24);
  color: #fff;
}
.cmt-input-wrap .input {
  padding-right: 78px;
}
.c-time {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #e4e6ed;
}

/* Speed Picker Popover */
.speed-picker {
  position: relative;
}
.speed-menu {
  position: absolute;
  right: 0;
  bottom: 38px;
  min-width: 92px;
  padding: 5px;
  border-radius: 10px;
  background: rgba(18, 19, 25, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 12;
}
.sp-opt {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: #d4d4dc;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.sp-opt:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.sp-opt.active {
  color: #ff8896;
  background: rgba(250, 64, 89, 0.15);
}

/* Sleep Timer Paused Overlay */
.sleep-card {
  max-width: 360px;
}
.sleep-card-head {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #ffd5dc;
  font-size: 15px;
}
.sleep-card-desc {
  font-size: 13px;
  color: var(--text-2);
  line-height: 1.55;
}
.c-btn:focus-visible,
.c-speed:focus-visible,
.p-scrub:focus-visible,
.act-chip:focus-visible,
.kbd-close:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}

/* Keyboard Shortcuts Overlay */
.watch-kbd-overlay {
  position: absolute;
  inset: 0;
  z-index: 9;
  background: rgba(8, 9, 14, 0.72);
  backdrop-filter: blur(8px);
  display: grid;
  place-items: center;
  padding: 16px;
}
.watch-kbd-dialog {
  width: min(470px, 100%);
  background: #171820;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 14px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.kbd-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.kbd-close {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.kbd-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px 14px;
  font-size: 12.5px;
  color: var(--text-2);
}
.kbd-grid > div {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.kbd-grid kbd {
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.09);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.kbd-tip {
  font-size: 12px;
  color: var(--text-3);
  border-top: 1px solid var(--border);
  padding-top: 8px;
}

/* Info Card */
.info-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.meta-badges {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  color: #acadb7;
}
.cat-tag {
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 12px;
  font-weight: 600;
  color: #f4f4f6;
}
.reason-wrap {
  position: relative;
}
.reason-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid rgba(45, 212, 191, 0.32);
  background: rgba(45, 212, 191, 0.14);
  color: var(--cyan);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.reason-pill:hover {
  background: rgba(45, 212, 191, 0.24);
  color: #ffffff;
}
.reason-pop {
  position: absolute;
  left: 0;
  top: calc(100% + 8px);
  width: min(320px, 84vw);
  padding: 13px 14px;
  border-radius: 12px;
  background: #171820;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.52);
  z-index: 25;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.reason-pop strong {
  font-size: 13px;
  color: #fff;
}
.reason-pop p {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}
.rp-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.view-stat {
  font-size: 12.5px;
  color: #aaaeb9;
}
.watch-title {
  order: -1;
  font-size: 21px;
  font-weight: 800;
  line-height: 1.38;
  overflow-wrap: anywhere;
}

.creator-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}
.creator-info {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.creator-link-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.creator-link-wrap:hover .cr-name {
  color: #ff8896;
}
.cr-name {
  font-size: 14.5px;
  font-weight: 700;
}
.cr-handle {
  font-size: 12px;
  color: #aaaeb9;
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.later-button {
  border-radius: 20px;
  height: 33px;
  font-size: 13px;
  padding: 0 10px;
}
.act-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.act-chip:hover {
  background: rgba(255, 255, 255, 0.12);
}
.act-chip.active {
  color: var(--rose);
  border-color: rgba(244, 63, 94, 0.5);
  background: rgba(244, 63, 94, 0.14);
}
.act-chip.saved {
  color: #fbbf24;
  border-color: rgba(251, 191, 36, 0.5);
  background: rgba(251, 191, 36, 0.14);
}

.watch-desc {
  font-size: 14px;
  color: var(--text-2);
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.collapsed {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.expand-btn {
  align-self: flex-start;
}
.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.tag-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  font-size: 12px;
  color: var(--text-2);
}
.tag-pill:hover {
  background: rgba(250, 64, 89, 0.18);
  color: #ffd5dc;
}

/* Comments */
.comments-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.comments-card h3 {
  font-size: 16px;
  font-weight: 700;
}
.cmt-form {
  display: flex;
  gap: 10px;
}
.cmt-empty {
  font-size: 13px;
  color: var(--text-3);
  padding: 18px 0;
  text-align: center;
}
.cmt-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cmt-item {
  padding: 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
}
.cmt-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  margin-bottom: 5px;
}
.cmt-meta span {
  color: var(--text-3);
}
.cmt-item p {
  font-size: 13.5px;
  color: var(--text-2);
  line-height: 1.5;
}

/* Right Sidebar */
.watch-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.side-ad-wrap {
  border-radius: 14px;
  overflow: hidden;
}
.related-box {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.rel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.rel-head h3 {
  font-size: 17px;
  font-weight: 700;
}
.play-next {
  accent-color: var(--rose);
  font-size: 13px;
  color: #cdced7;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.rel-empty {
  font-size: 13px;
  color: var(--text-3);
  padding: 20px 0;
  text-align: center;
}
.rel-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rel-card-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px;
  border-radius: 10px;
  border: 1px solid transparent;
  transition: background-color 0.15s, border-color 0.15s;
  min-width: 0;
}
.rel-card-row:hover {
  background: rgba(255, 255, 255, 0.05);
}
.rel-card-row.is-next {
  background: rgba(250, 64, 89, 0.08);
  border-color: rgba(250, 64, 89, 0.25);
}
.rel-item {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: 42% minmax(0, 1fr);
  gap: 11px;
}
.q-add-btn {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: #d4d4dc;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s;
}
.q-add-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.q-add-btn.added {
  background: rgba(250, 64, 89, 0.18);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}
.q-add-btn:focus-visible,
.queue-nav-btn:focus-visible,
.moment-nav-btn:focus-visible,
.rel-item:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}
.rel-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  background: #000;
}
.next-badge {
  position: absolute;
  left: 5px;
  top: 5px;
  z-index: 2;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--rose);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
}
.rel-dur {
  position: absolute;
  right: 4px;
  bottom: 4px;
  z-index: 2;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(8, 9, 12, 0.85);
  font-size: 10.5px;
  font-weight: 700;
}
.rel-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.rel-title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rel-creator {
  font-size: 12px;
  color: #aaaeb9;
}
.rel-reason {
  align-self: flex-start;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(45, 212, 191, 0.14);
  color: var(--cyan);
  font-size: 10.5px;
  font-weight: 600;
}

@media (max-width: 1080px) {
  .watch-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .rel-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}
@media (max-width: 900px) {
  .watch-page {
    padding: 12px 14px 84px;
  }
  .watch-title {
    font-size: 18px;
  }
  .cmt-form {
    flex-direction: column;
  }
}
@media (max-width: 640px) {
  .watch-page {
    gap: 12px;
  }
  .watch-nav {
    gap: 6px;
  }
  .nav-right {
    gap: 5px;
  }
  .watch-nav .btn-sm {
    padding: 6px 9px;
    gap: 4px;
  }
  .privacy-shortcut span {
    display: none;
  }
  .privacy-shortcut {
    min-width: 34px;
    padding: 6px;
  }
  .rel-list {
    grid-template-columns: minmax(0, 1fr);
  }
  .kbd-btn,
  .vol-slider,
  .theater-control,
  .pip-control,
  .cmt-ts-hint {
    display: none;
  }
  .action-bar{position:relative}
  .share-picker{position:static}
  .share-menu{right:0;left:auto;max-width:100%}
  .c-btn,
  .c-speed {
    height: 34px;
  }
  .c-btn {
    width: 34px;
  }
  .player-box.portrait {
    height: min(56dvh, 143vw);
    min-height: 280px;
  }
  .player-controls {
    padding: 14px 10px 8px;
  }
  .ctrl-left,
  .ctrl-right {
    gap: 5px;
  }
  .action-bar {
    gap: 6px;
  }
  .act-chip {
    padding: 7px 9px;
  }
  .upnext-preview {
    grid-template-columns: 96px 1fr;
  }
  .kbd-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<style scoped>
.player-box:not(:fullscreen){box-sizing:content-box;width:calc(100% - 2px);padding-bottom:74px}
.player-box:not(:fullscreen) .player-controls{padding:6px 13px 10px;background:#14151c;user-select:none;-webkit-user-select:none}
.player-box .p-scrub{touch-action:none}
.player-box:not(:fullscreen) .center-play{margin-top:-37px}
@media(max-width:460px){
 .watch-nav .btn-sm{padding:5px 8px;font-size:11.5px;gap:4px}
 .shorts-label{display:none}
 .player-box:not(:fullscreen) .player-controls{padding:5px 8px 10px}
 .ctrl-row{gap:3px}.ctrl-left,.ctrl-right{gap:3px}
 .c-btn{width:30px;height:30px}
 .c-time{font-size:10px;white-space:nowrap}.c-speed{height:30px;padding:0 6px;font-size:11px}
}
@media(max-width:365px){.ctrl-left a[aria-label="播放下一条"]{display:none}}
</style>
