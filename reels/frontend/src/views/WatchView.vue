<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, requestReelsAd, type EcoAd, type ShortVideo } from '../api/client'
import { copyWatchLink, placeCaptions, playedSeconds, watchClock } from '../api/playback'
import ChannelMark from '../components/ChannelMark.vue'
import CommentContent from '../components/CommentContent.vue'
import CoverImage from '../components/CoverImage.vue'
import ReelAdCard from '../components/ReelAdCard.vue'
import ReelIcon from '../components/ReelIcon.vue'
import ReportVideo from '../components/ReportVideo.vue'
import WatchLater from '../components/WatchLater.vue'
import { notify, reelsSession, reportVideoProgressSafely } from '../stores/session'

const route = useRoute()
const router = useRouter()

const speedOptions = [0.5, 0.75, 1, 1.25, 1.5, 2]

function readStoredAutoNext(): boolean {
  try {
    const v = localStorage.getItem('reels_auto_next')
    return v === null ? true : v === '1'
  } catch {
    return true
  }
}

function readStoredSpeed(): number {
  try {
    const n = Number(localStorage.getItem('reels_watch_speed') || '1')
    return speedOptions.includes(n) ? n : 1
  } catch {
    return 1
  }
}

const theater = ref(false)
const captions = ref(false)
const captionsOn = ref(true)
const autoNext = ref(readStoredAutoNext())
const looping = ref(false)
const inPip = ref(false)
const pipSupported = ref(typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && Boolean(document.pictureInPictureEnabled))
const expanded = ref(false)
const portrait = ref(false)
const speedMenuOpen = ref(false)
const shareMenuOpen = ref(false)
const kbdHelpOpen = ref(false)
const commentInputEl = ref<HTMLInputElement | null>(null)
const tapPulse = ref<'left' | 'right' | ''>('')
let tapPulseTimer = 0

const video = ref<ShortVideo | null>(null)
const related = ref<ShortVideo[]>([])
// Keep the queue in this component only. A visitor without an account should not loop between two clips.
const playedInQueue = new Set<number>()
watch(()=>reelsSession.me.id,()=>playedInQueue.clear())
const sidebarAd = ref<EcoAd | null>(null)
const loading = ref(true)
const errorMsg = ref('')

const videoEl = ref<HTMLVideoElement | null>(null)
const playerBoxEl = ref<HTMLElement | null>(null)
const progressTrackEl = ref<HTMLElement | null>(null)

const paused = ref(false)
const muted = ref(false)
const volume = ref(1)
const playbackRate = ref(readStoredSpeed())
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
const upNextCountdown = ref(0)
let countdownTimer = 0
function clearUpNextCountdown() {
  window.clearInterval(countdownTimer)
  countdownTimer = 0
  upNextCountdown.value = 0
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
const nextVideo = computed<ShortVideo | null>(() => related.value[0] || null)
const progressPercent = computed(() => {
  if (!duration.value || duration.value <= 0) return 0
  return Math.min(100, Math.max(0, (currentTime.value / duration.value) * 100))
})
const hoverClock = computed(() => {
  if (hoverRatio.value === null) return ''
  return formatClock(hoverRatio.value * duration.value)
})

watch(autoNext, (v) => {
  try {
    localStorage.setItem('reels_auto_next', v ? '1' : '0')
  } catch {
    // ignore
  }
  if (!v) clearUpNextCountdown()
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
  try {
    localStorage.setItem('reels_watch_speed', String(rate))
  } catch {
    // ignore
  }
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
  const target = Math.max(0, Math.min(duration.value, el.currentTime + deltaSec))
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
}

function playNextEpisode() {
  clearUpNextCountdown()
  if (!nextVideo.value) return
  router.push(`/watch/${nextVideo.value.id}`)
}

function replayCurrent() {
  clearUpNextCountdown()
  const el = videoEl.value
  if (!el) return
  el.currentTime = 0
  currentTime.value = 0
  el.play().then(() => (paused.value = false)).catch(() => {})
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
    if (shareMenuOpen.value) {
      shareMenuOpen.value = false
      e.preventDefault()
      return
    }
    if (upNextCountdown.value > 0) {
      clearUpNextCountdown()
      e.preventDefault()
      return
    }
  }
  if (
    !videoEl.value ||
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
  loading.value = true
  errorMsg.value = ''
  videoError.value = false
  sidebarAd.value = null
  expanded.value = false
  captions.value = false
  captionsOn.value = true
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
    reelsSession.deletedHistoryIds.delete(found.id)
    duration.value = found.durationSec || 10
    playedInQueue.add(id)
    const candidates=(relRes.items.length > 0 ? relRes.items : allRes.items).filter(item=>item.id!==id)
    const remaining=candidates.filter(item=>!playedInQueue.has(item.id))
    related.value = [...remaining,...candidates.filter(item=>playedInQueue.has(item.id))].slice(0,10)
    comments.value = cmtRes.items || []
    loading.value = false

    reelsApi.recordView(id).catch(() => {})
    requestReelsAd(800, found.category).then((ad) => {
      if (seq === loadSeq && ad && ad.title) sidebarAd.value = ad
    })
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

function onVideoEnded() {
  if (looping.value) return
  paused.value = true
  flushWatchProgress(true)
  if (autoNext.value && nextVideo.value && !playedInQueue.has(nextVideo.value.id)) {
    clearUpNextCountdown()
    upNextCountdown.value = 5
    countdownTimer = window.setInterval(() => {
      if (upNextCountdown.value <= 1) {
        playNextEpisode()
      } else {
        upNextCountdown.value -= 1
      }
    }, 1000)
  }
}

function togglePlay() {
  clearUpNextCountdown()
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
  if (shareMenuOpen.value && !target?.closest('.share-picker')) {
    shareMenuOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', shortcut)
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
  window.clearTimeout(hudTimer)
  window.clearTimeout(singleTapTimer)
  window.clearTimeout(tapPulseTimer)
  window.removeEventListener('keydown', shortcut)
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
          class="btn btn-glass btn-sm kbd-btn"
          title="播放器快捷键 (?)"
          @click="kbdHelpOpen = !kbdHelpOpen"
        >
          <ReelIcon name="keyboard" :size="14" />
          <span>快捷键</span>
        </button>
        <router-link v-if="video" :to="`/shorts?id=${video.id}`" class="btn btn-glass btn-sm">
          <ReelIcon name="film" :size="14" />
          <span>沉浸竖屏播放</span>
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
            :loop="looping"
            :muted="muted"
            @play="paused = false; clearUpNextCountdown()"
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
          <div v-if="videoError" class="player-err">
            <ReelIcon name="alert" :size="24" />
            <p>视频播放受阻，请点击重试</p>
            <button type="button" class="btn btn-rose btn-sm" @click="videoError = false; videoEl?.load()">
              重试
            </button>
          </div>

          <!-- Auto-Next Continuous Playback Countdown Overlay -->
          <div v-else-if="upNextCountdown > 0 && nextVideo" class="upnext-overlay">
            <div class="upnext-card">
              <span class="upnext-kicker">即将自动连播 · {{ upNextCountdown }}s</span>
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
                <button type="button" class="btn btn-rose btn-sm" @click="playNextEpisode">
                  <ReelIcon name="play" :size="13" />
                  <span>立即播放下一集</span>
                </button>
                <button type="button" class="btn btn-glass btn-sm" @click="replayCurrent">
                  <ReelIcon name="refresh" :size="13" />
                  <span>重播当前</span>
                </button>
                <button type="button" class="btn btn-outline btn-sm" @click="clearUpNextCountdown">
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
                    @click.stop="speedMenuOpen = !speedMenuOpen"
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
                <div><kbd>0</kbd> – <kbd>9</kbd><span>跳转进度 0%–90%</span></div>
              </div>
              <p class="kbd-tip">手机端双击画面左侧/右侧可快速快退或快进 5 秒。</p>
            </div>
          </div>
        </div>

        <!-- Video Info & Interactions -->
        <div class="info-card">
          <div class="meta-badges">
            <span class="cat-tag">{{ CAT_LABELS[video.category] || video.category }}</span>
            <span v-if="video.reason" class="reason-pill">
              <ReelIcon name="sparkles" :size="11" />
              <span>{{ video.reason }}</span>
            </span>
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

      <!-- Right Sidebar: Up-Next Queue + Related Recommendations + Optional Ad -->
      <aside class="watch-side">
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
            <router-link
              v-for="(item, idx) in related.slice(0, 3)"
              :key="item.id"
              :to="`/watch/${item.id}`"
              :class="['rel-item', { 'is-next': idx === 0 }]"
            >
              <div class="rel-thumb">
                <CoverImage :src="item.posterUrl" :alt="item.title" />
                <span v-if="idx === 0" class="next-badge">下一集</span>
                <span class="rel-dur">{{ formatClock(item.durationSec) }}</span>
              </div>
              <div class="rel-meta">
                <div class="rel-title">{{ item.title }}</div>
                <div class="rel-creator">{{ item.creatorName }}</div>
                <span v-if="item.reason" class="rel-reason">{{ item.reason }}</span>
              </div>
            </router-link>
          </div>
        </div>

        <div v-if="sidebarAd" class="side-ad-wrap">
          <ReelAdCard :ad="sidebarAd" :active="true" :compact="true" @skip="sidebarAd = null" />
        </div>

        <div v-if="related.length > 3" class="rel-list">
          <router-link v-for="item in related.slice(3)" :key="item.id" :to="'/watch/' + item.id" class="rel-item">
            <div class="rel-thumb">
              <CoverImage :src="item.posterUrl" :alt="item.title" />
              <span class="rel-dur">{{ formatClock(item.durationSec) }}</span>
            </div>
            <div class="rel-meta">
              <div class="rel-title">{{ item.title }}</div>
              <div class="rel-creator">{{ item.creatorName }}</div>
            </div>
          </router-link>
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
.reason-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(45, 212, 191, 0.14);
  color: var(--cyan);
  font-size: 11.5px;
  font-weight: 600;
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
.rel-item {
  display: grid;
  grid-template-columns: 42% minmax(0, 1fr);
  gap: 11px;
  padding: 5px;
  border-radius: 10px;
  transition: background-color 0.15s;
}
.rel-item:hover {
  background: rgba(255, 255, 255, 0.05);
}
.rel-item.is-next {
  background: rgba(250, 64, 89, 0.08);
  border: 1px solid rgba(250, 64, 89, 0.25);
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
}
@media (max-width: 900px) {
  .watch-page {
    padding: 12px 14px 28px;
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
.player-box:not(:fullscreen) .player-controls{padding:6px 13px 10px;background:#14151c}
.player-box:not(:fullscreen) .center-play{margin-top:-37px}
@media(max-width:460px){
 .player-box:not(:fullscreen) .player-controls{padding:5px 8px 10px}
 .ctrl-row{gap:3px}.ctrl-left,.ctrl-right{gap:3px}
 .c-time{font-size:10px;white-space:nowrap}.c-speed{padding:0 6px}
}
@media(max-width:365px){.ctrl-left a[aria-label="播放下一条"]{display:none}}
</style>
