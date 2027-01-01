<script setup lang="ts">
import ChannelMark from '../components/ChannelMark.vue'
import CommentContent from '../components/CommentContent.vue'
import WatchLater from '../components/WatchLater.vue'
import {playedSeconds,copyWatchLink,placeCaptions,watchClock} from '../api/playback'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, requestReelsAd, type EcoAd, type ShortVideo } from '../api/client'
import ReelAdCard from '../components/ReelAdCard.vue'
import ReelIcon from '../components/ReelIcon.vue'
import {
  notify,
  openPrivacyPanel,
  reelsSession,
  reportVideoProgressSafely
} from '../stores/session'

type FeedSlide =
  | { kind: 'video'; key: string; video: ShortVideo }
  | { kind: 'ad'; key: string; ad: EcoAd }

const route = useRoute()
const router = useRouter()

const categories = [
  { key: 'all', label: '推荐' },
  { key: 'sports', label: '运动' },
  { key: 'audio', label: '声学' },
  { key: 'camera', label: '影像' },
  { key: 'outdoor', label: '山野' }
]

const speedOptions = [0.75, 1, 1.25, 1.5, 2]

function readStoredShortsSpeed(): number {
  try {
    const raw = localStorage.getItem('reels_shorts_speed')
    if (!raw) return 1
    const n = Number(raw)
    return speedOptions.includes(n) ? n : 1
  } catch {
    return 1
  }
}

const category = ref(typeof route.query.category === 'string' ? route.query.category : 'all')
const videos = ref<ShortVideo[]>([])
const slides = ref<FeedSlide[]>([])
const currentIndex = ref(0)
const loading = ref(true)
const muted = ref(true)
const paused = ref(false)
const videoError = ref(false)
const currentTime = ref(0)
const duration = ref(10)
const playbackRate = ref(readStoredShortsSpeed())
const loopSlide = ref(true)
const inPip = ref(false)
const pipSupported = ref(typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && Boolean(document.pictureInPictureEnabled))
const shortcutsOpen = ref(false)
const reasonTipOpen = ref(false)
const privacyOpen = ref(false)
let wasPlayingBeforePrivacy = false
let returnFocusBeforePrivacy: HTMLElement | null = null
const draggingProgress = ref(false)
const hoverRatio = ref<number | null>(null)
const touchOffsetY = ref(0)
const hudText = ref('')
let hudTimer = 0
function flashHud(text: string) {
  hudText.value = text
  window.clearTimeout(hudTimer)
  hudTimer = window.setTimeout(() => {
    hudText.value = ''
  }, 850)
}

const videoEl = ref<HTMLVideoElement | null>(null)
const progressTrackEl = ref<HTMLElement | null>(null)
const progressMemory = new Map<number, number>()
const requestedAdAfterVideoIds = new Set<number>()
let feedSeq = 0
let wheelLock = false
let touchStartY = 0

// 3秒有效前景观看计时门控（防止误写观看历史）
const clock=watchClock()
let activeWatchEpoch=0

// 评论抽屉
const commentOpen = ref(false)
const comments = ref<any[]>([])
const commentInput = ref('')
const commentBusy = ref(false)

const currentSlide = computed<FeedSlide | null>(() => slides.value[currentIndex.value] || null)
const currentVideo = computed<ShortVideo | null>(() =>
  currentSlide.value?.kind === 'video' ? currentSlide.value.video : null
)
const progressPercent = computed(() => {
  if (!duration.value || duration.value <= 0) return 0
  return Math.min(100, Math.max(0, (currentTime.value / duration.value) * 100))
})
const hoverClock = computed(() => {
  if (hoverRatio.value === null) return ''
  return formatClock(hoverRatio.value * duration.value)
})

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function resetWatchGate() {
  clock.reset()
  activeWatchEpoch = reelsSession.historyEpoch
}

function saveCurrentVideoProgress(force=false){
  const v=currentVideo.value
  const el=videoEl.value
  if(!v||!el||videoError.value)return
  progressMemory.set(v.id,el.currentTime)
  if(!clock.due(el,force))return
  reportVideoProgressSafely(v,Math.max(1,Math.floor(el.currentTime)),activeWatchEpoch,playedSeconds(el))
}

async function buildFeed() {
  const seq = ++feedSeq
  loading.value = true
  requestedAdAfterVideoIds.clear()
  videoError.value = false
  try {
    const res = await reelsApi.listVideos({ category: category.value })
    if (seq !== feedSeq) return
    videos.value = res.items
    const built: FeedSlide[] = []
    for (const v of res.items) {
      if (v.lastPositionSec > 0 && !progressMemory.has(v.id)) {
        progressMemory.set(v.id, v.lastPositionSec)
      }
      built.push({ kind: 'video', key: `v-${v.id}`, video: v })
    }
    slides.value = built

    const targetId = Number(route.query.id || 0)
    const foundIdx = targetId > 0 ? built.findIndex((s) => s.kind === 'video' && s.video.id === targetId) : -1
    currentIndex.value = foundIdx >= 0 ? foundIdx : 0

    loading.value = false
    await nextTick()
    activateCurrentVideo()
    maybePrefetchUpcomingAd(seq)
  } catch (e: any) {
    if (seq === feedSeq) {
      loading.value = false
      notify(e.message || '加载视频流失败', 'error')
    }
  }
}

async function maybePrefetchUpcomingAd(expectedSeq = feedSeq) {
  let videoOrdinal = 0
  for (let idx = 0; idx < slides.value.length; idx++) {
    const s = slides.value[idx]
    if (s.kind !== 'video') continue
    videoOrdinal++
    if (videoOrdinal % 3 !== 0) continue
    if (idx >= currentIndex.value && idx <= currentIndex.value + 3) {
      const anchorVideoId = s.video.id
      if (requestedAdAfterVideoIds.has(anchorVideoId)) continue
      requestedAdAfterVideoIds.add(anchorVideoId)
      const ad = await requestReelsAd(2100, s.video.category)
      if (expectedSeq !== feedSeq || !ad || !ad.title) continue
      const insertAfter = slides.value.findIndex((item) => item.kind === 'video' && item.video.id === anchorVideoId)
      if (insertAfter < 0) continue
      const nextItem = slides.value[insertAfter + 1]
      if (nextItem && nextItem.kind === 'ad') continue
      slides.value.splice(insertAfter + 1, 0, {
        kind: 'ad',
        key: `ad-${anchorVideoId}-${ad.token}`,
        ad
      })
      if (insertAfter < currentIndex.value) {
        currentIndex.value += 1
      }
    }
  }
}

function activateCurrentVideo() {
  paused.value = false
  videoError.value = false
  commentOpen.value = false
  reasonTipOpen.value = false
  resetWatchGate()
  const slide = currentSlide.value
  if (!slide || slide.kind !== 'video') {
    if (videoEl.value) videoEl.value.pause()
    return
  }
  const el = videoEl.value
  if (!el) return
  const savedPos = progressMemory.get(slide.video.id) || 0
  reelsSession.deletedHistoryIds.delete(slide.video.id)
  duration.value = slide.video.durationSec || 10
  currentTime.value = savedPos < duration.value - 1 ? savedPos : 0
  if (el.readyState >= 1) {
    el.currentTime = currentTime.value
  }
  el.muted = muted.value
  el.playbackRate = playbackRate.value
  el.play().catch(() => {
    paused.value = true
  })
  reelsApi.recordView(slide.video.id).catch(() => {})
}

function onLoadedMetadata() {
  const el = videoEl.value
  const v = currentVideo.value
  if (!el || !v) return
  duration.value = el.duration || v.durationSec || 10
  el.playbackRate = playbackRate.value
  const savedPos = progressMemory.get(v.id) || 0
  if (savedPos > 0 && savedPos < duration.value - 1) {
    el.currentTime = savedPos
    currentTime.value = savedPos
  }
}

function onVideoError() {
  videoError.value = true
  paused.value = true
}

function retryVideo() {
  const el = videoEl.value
  if (!el) return
  videoError.value = false
  el.load()
  el.play().then(() => (paused.value = false)).catch(() => (paused.value = true))
}

function goTo(index: number) {
  if (slides.value.length === 0) return
  const clamped = Math.max(0, Math.min(slides.value.length - 1, index))
  if (clamped === currentIndex.value) return
  saveCurrentVideoProgress(true)
  currentIndex.value = clamped
  nextTick().then(() => {
    activateCurrentVideo()
    maybePrefetchUpcomingAd()
  })
}

function nextSlide() {
  if (currentIndex.value < slides.value.length - 1) {
    goTo(currentIndex.value + 1)
  } else {
    notify('已浏览至最后一条，回到首条', 'info')
    goTo(0)
  }
}

function prevSlide() {
  if (currentIndex.value > 0) goTo(currentIndex.value - 1)
}

function togglePlay() {
  const el = videoEl.value
  if (!el) return
  if (el.paused) {
    el.play().then(() => (paused.value = false)).catch(() => {})
  } else {
    el.pause()
    paused.value = true
    saveCurrentVideoProgress(true)
  }
}

function toggleMute() {
  muted.value = !muted.value
  if (videoEl.value) videoEl.value.muted = muted.value
  flashHud(muted.value ? '已静音' : '声音已开启')
}

function toggleLoopSlide() {
  loopSlide.value = !loopSlide.value
  flashHud(loopSlide.value ? '单条循环播放' : '播完自动下一条')
}

function onVideoEnded() {
  if (!loopSlide.value) {
    nextSlide()
  }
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

function seekToTimestamp(sec: number) {
  const el = videoEl.value
  if (!el) return
  const target = duration.value > 0 ? Math.max(0, Math.min(duration.value - 0.1, sec)) : Math.max(0, sec)
  el.currentTime = target
  currentTime.value = target
  commentOpen.value = false
  el.play().then(() => (paused.value = false)).catch(() => {})
  flashHud(`已跳转至 ${formatClock(target)}`)
}

function insertCommentTimestamp() {
  const stamp = formatClock(videoEl.value?.currentTime ?? currentTime.value)
  const prefix = commentInput.value.trim() ? `${commentInput.value.trim()} ` : ''
  commentInput.value = `${prefix}${stamp} `
}

function cycleSpeed() {
  const idx = speedOptions.indexOf(playbackRate.value)
  const next = speedOptions[(idx + 1) % speedOptions.length]
  playbackRate.value = next
  if (videoEl.value) videoEl.value.playbackRate = next
  try {
    localStorage.setItem('reels_shorts_speed', String(next))
  } catch {
    // ignore
  }
  flashHud(`倍速 ${next}x`)
  notify(`播放速度 ${next}x`, 'info')
}

function seekByDelta(delta: number) {
  const el = videoEl.value
  if (!el) return
  const next = Math.min(duration.value, Math.max(0, el.currentTime + delta))
  el.currentTime = next
  currentTime.value = next
  flashHud(delta > 0 ? `快进 ${delta} 秒` : `快退 ${Math.abs(delta)} 秒`)
}

function seekToPercent(pct: number) {
  const el = videoEl.value
  if (!el || !duration.value) return
  const target = Math.min(duration.value, Math.max(0, pct * duration.value))
  el.currentTime = target
  currentTime.value = target
  flashHud(`跳转至 ${Math.round(pct * 100)}%`)
}

function onTimeUpdate() {
  saveCurrentVideoProgress()
  const el = videoEl.value
  if (!el || draggingProgress.value) return
  currentTime.value = el.currentTime
  duration.value = el.duration || currentVideo.value?.durationSec || 10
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

function onProgressPointerDown(e: PointerEvent) {
  draggingProgress.value = true
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  hoverRatio.value = ratioFromClientX(e.clientX)
  seekFromClientX(e.clientX)
}

function onProgressPointerMove(e: PointerEvent) {
  hoverRatio.value = ratioFromClientX(e.clientX)
  if (!draggingProgress.value) return
  seekFromClientX(e.clientX)
}

function onProgressPointerLeave() {
  if (!draggingProgress.value) hoverRatio.value = null
}

function onProgressPointerUp() {
  draggingProgress.value = false
  hoverRatio.value = null
}

function onWheel(e: WheelEvent) {
  if (commentOpen.value || reelsSession.authOpen || shortcutsOpen.value || privacyOpen.value) return
  if (wheelLock) return
  if (Math.abs(e.deltaY) < 24) return
  wheelLock = true
  if (e.deltaY > 0) nextSlide()
  else prevSlide()
  setTimeout(() => (wheelLock = false), 420)
}

function onTouchStart(e: TouchEvent) {
  if (draggingProgress.value) return
  touchStartY = e.touches[0].clientY
  touchOffsetY.value = 0
}

function onTouchMove(e: TouchEvent) {
  if (draggingProgress.value) return
  const dy = e.touches[0].clientY - touchStartY
  touchOffsetY.value = Math.max(-72, Math.min(72, dy * 0.35))
}

function onTouchEnd(e: TouchEvent) {
  const dy = touchStartY - e.changedTouches[0].clientY
  touchOffsetY.value = 0
  if (Math.abs(dy) > 48) {
    if (dy > 0) nextSlide()
    else prevSlide()
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || reelsSession.authOpen || privacyOpen.value || document.querySelector('dialog[open]')) return
  const tag = (e.target as HTMLElement)?.tagName
  if (tag === 'BUTTON' && e.key === ' ') return
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (e.key === 'Escape') {
    shortcutsOpen.value = false
    commentOpen.value = false
    reasonTipOpen.value = false
    return
  }
  if (e.key === '?') {
    e.preventDefault()
    shortcutsOpen.value = !shortcutsOpen.value
    return
  }
  if (shortcutsOpen.value || commentOpen.value) return
  if (/^[0-9]$/.test(e.key) && duration.value > 0) {
    e.preventDefault()
    seekToPercent(Number(e.key) / 10)
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'j') {
    e.preventDefault()
    nextSlide()
  } else if (e.key === 'ArrowUp' || e.key === 'k') {
    e.preventDefault()
    prevSlide()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    seekByDelta(2)
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    seekByDelta(-2)
  } else if (e.key === ' ') {
    e.preventDefault()
    togglePlay()
  } else if (e.key.toLowerCase() === 'm') {
    toggleMute()
  } else if (e.key.toLowerCase() === 's') {
    cycleSpeed()
  } else if (e.key.toLowerCase() === 'r') {
    toggleLoopSlide()
  } else if (e.key.toLowerCase() === 'p') {
    togglePip()
  }
}

function onVisibilityChange() {
  const el = videoEl.value
  if (!el) return
  if (document.visibilityState !== 'visible') {
    saveCurrentVideoProgress(true)
    if(document.pictureInPictureElement===el)return
    clock.stop()
    el.pause()
  } else if (currentSlide.value?.kind === 'video' && !paused.value && !privacyOpen.value) {
    el.play().catch(() => {})
  }
}

function onPrivacyOpened() {
  if (privacyOpen.value) return
  privacyOpen.value = true
  reasonTipOpen.value = false
  shortcutsOpen.value = false
  const active = document.activeElement
  returnFocusBeforePrivacy = active instanceof HTMLElement ? active : null
  const el = videoEl.value
  wasPlayingBeforePrivacy = Boolean(
    currentSlide.value?.kind === 'video' && el && !el.paused && !el.ended && !videoError.value
  )
  if (wasPlayingBeforePrivacy && el) {
    saveCurrentVideoProgress(true)
    clock.stop()
    el.pause()
    paused.value = true
  }
}

function onPrivacyClosed() {
  if (!privacyOpen.value) return
  privacyOpen.value = false
  const el = videoEl.value
  const shouldResume = wasPlayingBeforePrivacy
  const targetFocus = returnFocusBeforePrivacy
  wasPlayingBeforePrivacy = false
  returnFocusBeforePrivacy = null

  if (
    shouldResume &&
    currentSlide.value?.kind === 'video' &&
    el &&
    document.visibilityState === 'visible' &&
    !el.ended &&
    !videoError.value
  ) {
    el.play().then(() => (paused.value = false)).catch(() => {})
  }
  if (targetFocus && document.contains(targetFocus)) {
    window.requestAnimationFrame(() => {
      if (!privacyOpen.value && document.contains(targetFocus)) {
        targetFocus.focus({ preventScroll: true })
      }
    })
  }
}

async function handleLike(v: ShortVideo) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后再点赞', 'info')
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

async function handleBookmark(v: ShortVideo) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后再收藏', 'info')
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

async function handleSubscribe(v: ShortVideo) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后再订阅创作者', 'info')
    return
  }
  try {
    const res = await reelsApi.toggleSubscribe(v.id)
    for (const s of slides.value) {
      if (s.kind === 'video' && s.video.creatorName === v.creatorName) {
        s.video.subscribed = res.subscribed
      }
    }
    notify(res.subscribed ? `已订阅 ${v.creatorName}` : `已取消订阅 ${v.creatorName}`, 'success')
  } catch (e: any) {
    notify(e.message || '订阅操作失败', 'error')
  }
}

async function handleHide(v: ShortVideo) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后反馈偏好', 'info')
    return
  }
  const removedIdx = slides.value.findIndex((s) => s.kind === 'video' && s.video.id === v.id)
  if (removedIdx < 0) return
  const removedSlide = slides.value[removedIdx]
  try {
    const res = await reelsApi.toggleHide(v.id)
    if (res.hidden) {
      slides.value.splice(removedIdx, 1)
      if (currentIndex.value >= slides.value.length) {
        currentIndex.value = Math.max(0, slides.value.length - 1)
      }
      await nextTick()
      activateCurrentVideo()
      notify('已减少同类推荐', 'info', {
        label: '撤销',
        onClick: async () => {
          try {
            await reelsApi.toggleHide(v.id)
            slides.value.splice(Math.min(removedIdx, slides.value.length), 0, removedSlide)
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

async function openComments(v: ShortVideo) {
  commentOpen.value = true
  try {
    const res = await reelsApi.listComments(v.id)
    comments.value = res.items
  } catch {
    comments.value = []
  }
}

async function postComment() {
  const v = currentVideo.value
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
  } catch (e: any) {
    notify(e.message || '发表失败', 'error')
  } finally {
    commentBusy.value = false
  }
}

async function handleShare(v: ShortVideo) {
  
  try{await copyWatchLink(v.id);notify('已复制播放链接','success')}
  catch{notify('浏览器未允许复制，请在播放页复制地址栏链接','error')}
}

function selectCategory(key: string) {
  category.value = key
  buildFeed()
}

function formatNum(n: number): string {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  return String(n)
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('privacy-opened', onPrivacyOpened)
  window.addEventListener('open-privacy', onPrivacyOpened)
  window.addEventListener('privacy-closed', onPrivacyClosed)
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (reelsSession.loaded) buildFeed()
})

watch(
  () => [reelsSession.loaded, reelsSession.me.id],
  ([loaded]) => {
    progressMemory.clear()
    if (loaded) buildFeed()
  }
)

onBeforeUnmount(() => {
  window.clearTimeout(hudTimer)
  saveCurrentVideoProgress(true)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('privacy-opened', onPrivacyOpened)
  window.removeEventListener('open-privacy', onPrivacyOpened)
  window.removeEventListener('privacy-closed', onPrivacyClosed)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="shorts-root" @wheel="onWheel">
    <!-- Top Floating Channel Bar -->
    <header class="shorts-top">
      <div class="channel-strip" role="tablist" aria-label="沉浸频道">
        <button
          v-for="c in categories"
          :key="c.key"
          type="button"
          :class="['ch-chip', { active: category === c.key }]"
          @click="selectCategory(c.key)"
        >
          {{ c.label }}
        </button>
      </div>

      <div class="shorts-top-right">
        <button
          v-if="currentVideo"
          type="button"
          class="btn btn-glass btn-sm"
          @click="router.push(`/watch/${currentVideo.id}`)"
        >
          详情
        </button>
        <button type="button" class="icon-pill mob-only" aria-label="隐私设置" @click="openPrivacyPanel">
          <ReelIcon name="shield" :size="15" />
        </button>
      </div>
    </header>

    <img v-if="currentVideo" class="backdrop" :src="currentVideo.posterUrl" alt=""/>
    <!-- Center Vertical Cinema Stage -->
    <main
      class="stage-wrap"
      @touchstart.passive="onTouchStart"
      @touchmove.passive="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="touchOffsetY = 0"
    >
      <div v-if="loading" class="phone-frame loading-frame">正在加载沉浸视频流…</div>

      <div v-else-if="!currentSlide" class="phone-frame loading-frame">
        <ReelIcon name="alert" :size="26" />
        <p>该频道暂无可播放的视频</p>
        <button type="button" class="btn btn-rose btn-sm" @click="selectCategory('all')">返回推荐流</button>
      </div>

      <div
        v-else
        class="phone-frame"
        :style="touchOffsetY ? { transform: `translateY(${touchOffsetY}px)` } : undefined"
      >
        <!-- Video Slide -->
        <template v-if="currentSlide.kind === 'video' && currentVideo">
          <video
            ref="videoEl"
            :key="currentVideo.id"
            :src="currentVideo.videoUrl"
            :poster="currentVideo.posterUrl"
            class="video-el"
            playsinline
            :loop="loopSlide"
            @pause="clock.stop"
            @ended="onVideoEnded"
            @enterpictureinpicture="inPip = true"
            @leavepictureinpicture="inPip = false; onVisibilityChange()"
            :muted="muted"
            @click="togglePlay"
            @loadedmetadata="onLoadedMetadata"
            @playing="clock.start"
            @waiting="clock.stop"
            @seeking="clock.stop"
            @timeupdate="onTimeUpdate"
            @error="onVideoError"
          ><track v-if="currentVideo.videoUrl.includes('/studio/media/')" kind="captions" label="中文" srclang="zh" :src="'/reels/api/local/studio/captions/'+currentVideo.id" default @load="placeCaptions($event,62)"/></video>

          <div v-if="hudText" class="shorts-hud" aria-live="polite">{{ hudText }}</div>

          <div class="video-gradient"></div>

          <div v-if="videoError" class="video-err-box">
            <ReelIcon name="alert" :size="24" />
            <p>视频加载受阻，可点击重试或切换下一条</p>
            <button type="button" class="btn btn-rose btn-sm" @click="retryVideo">重新加载</button>
          </div>

          <button v-else-if="paused" type="button" class="center-play" aria-label="继续播放" @click="togglePlay">
            <ReelIcon name="play" :size="28" />
          </button>

          <!-- Top Controls inside Frame -->
          <div class="stage-top">
            <WatchLater v-if="currentVideo" :video="currentVideo"/>
            <span class="pill-info">
              {{ currentIndex + 1 }} / {{ slides.length }} · {{ CAT_LABELS[currentVideo.category] || currentVideo.category }}
            </span>
            <div class="top-btns">
              <button type="button" class="icon-pill mob-only" :disabled="currentIndex === 0" aria-label="上一条" @click="prevSlide">
                <ReelIcon name="up" :size="15" />
              </button>
              <button type="button" class="icon-pill mob-only" aria-label="下一条" @click="nextSlide">
                <ReelIcon name="down" :size="15" />
              </button>
              <button type="button" class="speed-pill" title="切换播放倍速 (快捷键 S)" @click="cycleSpeed">
                {{ playbackRate }}x
              </button>
              <button
                type="button"
                :class="['icon-pill', { active: !loopSlide }]"
                :aria-pressed="!loopSlide"
                :aria-label="loopSlide ? '切换为播完自动下一条' : '切换为单条循环'"
                :title="loopSlide ? '当前单条循环，点击切自动连播 (R)' : '当前播完自动下一条 (R)'"
                @click="toggleLoopSlide"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M17 2l4 4-4 4" />
                  <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                  <path d="M7 22l-4-4 4-4" />
                  <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                </svg>
              </button>
              <button
                v-if="pipSupported"
                type="button"
                :class="['icon-pill desk-only', { active: inPip }]"
                :aria-pressed="inPip"
                aria-label="画中画"
                title="浏览器画中画 (P)"
                @click="togglePip"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="14" rx="2" />
                  <rect x="12" y="10.5" width="7" height="5.5" rx="1" fill="currentColor" />
                </svg>
              </button>
              <button type="button" class="icon-pill" aria-label="刷新推荐" title="刷新频道内容" @click="buildFeed">
                <ReelIcon name="refresh" :size="15" />
              </button>
              <button
                type="button"
                class="icon-pill"
                :aria-label="muted ? '开启声音' : '静音'"
                :title="muted ? '开启声音 (M)' : '静音 (M)'"
                @click="toggleMute"
              >
                <ReelIcon :name="muted ? 'volume-off' : 'volume-on'" :size="15" />
              </button>
            </div>
          </div>

          <!-- Right Action Stack -->
          <div class="action-rail">
            <router-link :to="`/channel/${encodeURIComponent(currentVideo.creatorHandle)}`" class="creator-av" :aria-label="`${currentVideo.creatorName} 的频道`">
              <ChannelMark :name="currentVideo.creatorName" :category="currentVideo.category"/>
            </router-link>

            <button type="button" :class="['act-btn', { active: currentVideo.liked }]" aria-label="点赞" @click="handleLike(currentVideo)">
              <span class="ico"><ReelIcon :name="currentVideo.liked ? 'heart-fill' : 'heart'" :size="19" /></span>
              <span>{{ formatNum(currentVideo.likeCount) }}</span>
            </button>

            <button type="button" class="act-btn" aria-label="查看评论" @click="openComments(currentVideo)">
              <span class="ico"><ReelIcon name="comment" :size="19" /></span>
              <span>{{ currentVideo.commentCount }}</span>
            </button>

            <button type="button" :class="['act-btn', { saved: currentVideo.bookmarked }]" aria-label="收藏" @click="handleBookmark(currentVideo)">
              <span class="ico"><ReelIcon :name="currentVideo.bookmarked ? 'bookmark-fill' : 'bookmark'" :size="19" /></span>
              <span>{{ formatNum(currentVideo.bookmarkCount) }}</span>
            </button>

            <button type="button" class="act-btn" aria-label="分享" @click="handleShare(currentVideo)">
              <span class="ico"><ReelIcon name="share" :size="18" /></span>
              <span>{{ formatNum(currentVideo.shareCount) }}</span>
            </button>

            <button type="button" class="act-btn" aria-label="不感兴趣" title="不感兴趣" @click="handleHide(currentVideo)">
              <span class="ico"><ReelIcon name="eye-off" :size="17" /></span>
              <span>不看</span>
            </button>
          </div>

          <!-- Bottom Metadata + Interactive Scrub Bar -->
          <div class="video-meta">
            <div class="creator-row">
              <router-link :to="`/channel/${encodeURIComponent(currentVideo.creatorHandle)}`" class="creator-channel-link">
                <strong>{{ currentVideo.creatorName }}</strong>
                <span class="handle">{{ currentVideo.creatorHandle }}</span>
              </router-link>
              <button
                type="button"
                :class="['sub-mini', { active: currentVideo.subscribed }]"
                @click="handleSubscribe(currentVideo)"
              >
                {{ currentVideo.subscribed ? '已订阅' : '+ 订阅' }}
              </button>
            </div>
            <div v-if="currentVideo.reason" class="reason-tag-wrap">
              <button
                type="button"
                class="reason-tag"
                :aria-expanded="reasonTipOpen"
                title="查看推荐原因"
                @click.stop="reasonTipOpen = !reasonTipOpen"
              >
                <ReelIcon name="sparkles" :size="11" />
                <span>{{ currentVideo.reason }}</span>
              </button>
              <div v-if="reasonTipOpen" class="shorts-reason-pop" role="region" aria-label="推荐原因" @click.stop>
                <span>{{ currentVideo.reason }}</span>
                <button type="button" class="srp-link" @click="reasonTipOpen = false; openPrivacyPanel()">
                  隐私与推荐设置
                </button>
                <button type="button" class="srp-close" aria-label="关闭" @click="reasonTipOpen = false">
                  <ReelIcon name="close" :size="12" />
                </button>
              </div>
            </div>
            <h2 class="v-title">{{ currentVideo.title }}</h2>
            <router-link :to="'/watch/'+currentVideo.id" class="view-details">详情与举报 <ReelIcon name="arrow-right" :size="13"/></router-link>
            <div class="meta-bar">
              <span class="music-line">
                <ReelIcon name="music" :size="12" />
                <span>{{ currentVideo.musicTitle }}</span>
              </span>
              <span class="timecode">{{ formatClock(currentTime) }} / {{ formatClock(duration) }}</span>
            </div>

            <div
              ref="progressTrackEl"
              class="scrub-hit"
              role="slider"
              tabindex="0"
              aria-label="播放进度"
              :aria-valuemin="0"
              :aria-valuemax="Math.round(duration)"
              :aria-valuenow="Math.round(currentTime)"
              @keydown.left.stop.prevent="seekByDelta(-2)"
              @keydown.right.stop.prevent="seekByDelta(2)"
              @keydown.home.stop.prevent="seekToPercent(0)"
              @touchstart.stop
              @touchmove.stop
              @touchend.stop
              @pointerdown="onProgressPointerDown"
              @pointermove="onProgressPointerMove"
              @pointerup="onProgressPointerUp"
              @pointercancel="onProgressPointerUp"
              @pointerleave="onProgressPointerLeave"
            >
              <span
                v-if="hoverRatio !== null"
                class="scrub-tip"
                :style="{ left: `${Math.min(92, Math.max(8, hoverRatio * 100))}%` }"
              >
                {{ hoverClock }}
              </span>
              <div class="scrub-track">
                <div class="scrub-fill" :style="{ width: progressPercent + '%' }">
                  <span class="scrub-thumb"></span>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- Promoted Ad Slide (REELS_CARD) -->
        <ReelAdCard
          v-else-if="currentSlide.kind === 'ad'"
          :ad="currentSlide.ad"
          :active="true"
          @skip="nextSlide"
        />
      </div>

      <!-- Desktop Side Controls -->
      <div class="nav-arrows">
        <button type="button" class="arrow-btn" :disabled="currentIndex === 0" aria-label="上一条" title="上一条 (↑)" @click="prevSlide">
          <ReelIcon name="up" :size="20" />
        </button>
        <button type="button" class="arrow-btn" aria-label="下一条" title="下一条 (↓)" @click="nextSlide">
          <ReelIcon name="down" :size="20" />
        </button>
        <button
          type="button"
          :class="['help-btn', { active: shortcutsOpen }]"
          aria-label="键盘快捷键"
          title="快捷键说明 (?)"
          @click="shortcutsOpen = !shortcutsOpen"
        >
          <ReelIcon name="keyboard" :size="16" />
        </button>
      </div>

      <!-- Keyboard Shortcuts Popover -->
      <div v-if="shortcutsOpen" class="kbd-popover" role="dialog" aria-label="快捷键说明">
        <div class="kbd-head">
          <strong>快捷键</strong>
          <button type="button" class="x-mini" aria-label="关闭" @click="shortcutsOpen = false">
            <ReelIcon name="close" :size="13" />
          </button>
        </div>
        <div class="kbd-row"><kbd>↑</kbd> / <kbd>↓</kbd><span>切换视频</span></div>
        <div class="kbd-row"><kbd>Space</kbd><span>播放 / 暂停</span></div>
        <div class="kbd-row"><kbd>←</kbd> / <kbd>→</kbd><span>快退 / 快进 2 秒</span></div>
        <div class="kbd-row"><kbd>M</kbd><span>静音切换</span></div>
        <div class="kbd-row"><kbd>S</kbd><span>切换并记忆倍速</span></div>
        <div class="kbd-row"><kbd>0</kbd>–<kbd>9</kbd><span>跳转进度 0%–90%</span></div>
        <div class="kbd-row"><kbd>R</kbd><span>循环 / 自动连播</span></div>
        <div class="kbd-row"><kbd>P</kbd><span>画中画</span></div>
        <div class="kbd-row"><kbd>?</kbd><span>打开 / 关闭帮助</span></div>
      </div>
    </main>

    <!-- Comments Drawer -->
    <aside v-if="commentOpen && currentVideo" class="cmt-drawer" role="dialog" aria-label="评论列表">
      <div class="cmt-head">
        <strong>评论 ({{ currentVideo.commentCount }})</strong>
        <button type="button" class="x-btn" aria-label="关闭评论" @click="commentOpen = false">
          <ReelIcon name="close" :size="15" />
        </button>
      </div>
      <div class="cmt-body">
        <div v-if="comments.length === 0" class="cmt-empty">暂无评论，来写下第一条观点</div>
        <div v-for="c in comments" :key="c.id" class="cmt-row">
          <div class="cmt-author">{{ c.authorName }} <span>{{ c.createdAt }}</span></div>
          <p><CommentContent :text="c.content" :duration="duration" @seek="seekToTimestamp" /></p>
        </div>
      </div>
      <form class="cmt-foot" @submit.prevent="postComment">
        <button type="button" class="cmt-ts-pill" title="插入当前时间点" @click="insertCommentTimestamp">
          {{ formatClock(currentTime) }}
        </button>
        <input v-model="commentInput" placeholder="发条友善的评论…" />
        <button type="submit" class="btn btn-rose btn-sm" :disabled="commentBusy">发送</button>
      </form>
    </aside>
  </div>
</template>

<style scoped>
.shorts-root {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: radial-gradient(circle at 52% 16%, #171a26 0%, #08090c 68%);
  position: relative;
  overflow: hidden;
}

.shorts-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 22px 6px;
  gap: 12px;
  z-index: 15;
}
.channel-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.channel-strip::-webkit-scrollbar { display: none; }
.ch-chip {
  padding: 6px 13px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.ch-chip.active { background: #fff; color: #08090c; border-color: #fff; }
.shorts-top-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

.stage-wrap {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 20px 18px;
}

.phone-frame {
  position: relative;
  width: min(420px, 100%);
  height: min(calc(100vh - 82px), 780px);
  height: min(calc(100dvh - 82px), 780px);
  border-radius: 20px;
  overflow: hidden;
  background: #000;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.72);
  transition: transform 0.18s ease-out;
}
.loading-frame {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-2);
  font-size: 14px;
}

.video-el { width: 100%; height: 100%; object-fit: cover; cursor: pointer; background: #000; }
.video-gradient {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(8, 9, 12, 0.56) 0%, transparent 24%, transparent 50%, rgba(8, 9, 12, 0.92) 100%);
}

.video-err-box {
  position: absolute;
  inset: 0;
  background: rgba(8, 9, 12, 0.85);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px;
  text-align: center;
  color: var(--text-2);
  font-size: 13px;
  z-index: 6;
}
.center-play {
  position: absolute;
  left: 50%;
  top: 46%;
  transform: translate(-50%, -50%);
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: rgba(8, 9, 12, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.24);
  backdrop-filter: blur(8px);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 4;
}

.stage-top {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  z-index: 5;
}
.pill-info {
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(8, 9, 12, 0.58);
  backdrop-filter: blur(8px);
  font-size: 11.5px;
  font-weight: 600;
  color: #e4e6ed;
}
.top-btns { display: flex; gap: 6px; align-items: center; }
.icon-pill, .speed-pill {
  height: 30px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(8, 9, 12, 0.58);
  backdrop-filter: blur(8px);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.icon-pill { width: 30px; }
.speed-pill { padding: 0 9px; font-size: 11.5px; font-weight: 700; }
.icon-pill:disabled { opacity: 0.35; cursor: not-allowed; }
.icon-pill.active {
  background: rgba(250, 64, 89, 0.28);
  border-color: rgba(250, 64, 89, 0.55);
  color: #ffd5dc;
}
.ch-chip:focus-visible,
.icon-pill:focus-visible,
.speed-pill:focus-visible,
.act-btn:focus-visible,
.arrow-btn:focus-visible,
.help-btn:focus-visible,
.scrub-hit:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}
.shorts-hud {
  position: absolute;
  top: 56px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 7;
  padding: 5px 13px;
  border-radius: 999px;
  background: rgba(8, 9, 14, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  pointer-events: none;
  backdrop-filter: blur(8px);
}
.scrub-hit { position: relative; }
.scrub-tip {
  position: absolute;
  bottom: 22px;
  transform: translateX(-50%);
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.cmt-ts-pill {
  flex-shrink: 0;
  padding: 0 8px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(45, 212, 191, 0.34);
  background: rgba(45, 212, 191, 0.12);
  color: #5eead4;
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.cmt-ts-pill:hover {
  background: rgba(45, 212, 191, 0.24);
  color: #fff;
}
.mob-only { display: none; }
@media (max-width: 640px) {
  .desk-only { display: none; }
}

.action-rail {
  position: absolute;
  right: 10px;
  bottom: 126px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  z-index: 5;
}
.creator-av {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid #fff;
  margin-bottom: 2px;
}
.creator-av img { width: 100%; height: 100%; object-fit: cover; }

.act-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: transparent;
  border: none;
  color: #fff;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
}
.act-btn .ico {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(8, 9, 12, 0.56);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  display: grid;
  place-items: center;
  transition: transform 0.15s, background-color 0.15s;
}
.act-btn:hover .ico { transform: scale(1.06); background: rgba(255, 255, 255, 0.16); }
.act-btn.active .ico { color: var(--rose); background: rgba(244, 63, 94, 0.22); border-color: rgba(244, 63, 94, 0.45); }
.act-btn.saved .ico { color: #fbbf24; background: rgba(251, 191, 36, 0.2); border-color: rgba(251, 191, 36, 0.45); }

.video-meta {
  position: absolute;
  left: 14px;
  right: 68px;
  bottom: 14px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.creator-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.creator-channel-link { display: inline-flex; align-items: center; gap: 6px; color: inherit; }
.creator-channel-link:hover strong { color: #ff8896; }
.creator-row strong { font-size: 14.5px; }
.handle { font-size: 12px; color: var(--text-3); }
.sub-mini {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid rgba(244, 63, 94, 0.7);
  background: var(--rose);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.sub-mini.active {
  background: rgba(255, 255, 255, 0.14);
  border-color: rgba(255, 255, 255, 0.28);
  color: #e4e6ed;
}
.reason-tag-wrap {
  position: relative;
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.reason-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  align-self: flex-start;
  padding: 2px 8px;
  border: 1px solid rgba(45, 212, 191, 0.34);
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.18);
  color: var(--cyan);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.reason-tag:hover {
  background: rgba(45, 212, 191, 0.28);
  color: #fff;
}
.shorts-reason-pop {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(12, 14, 20, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  font-size: 11px;
  color: #d4d6e0;
}
.srp-link {
  border: 0;
  background: none;
  color: #5eead4;
  font-weight: 700;
  font-size: 11px;
  cursor: pointer;
}
.srp-close {
  border: 0;
  background: none;
  color: #a1a1aa;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.v-title { font-size: 15.5px; font-weight: 700; line-height: 1.3; }
.v-desc {
  font-size: 12.5px;
  color: #d4d7e0;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.meta-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11.5px; color: var(--text-2); }
.music-line { display: flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.timecode { flex-shrink: 0; font-variant-numeric: tabular-nums; color: #e4e6ed; font-weight: 600; }

.scrub-hit { padding: 8px 0 2px; cursor: pointer; touch-action: none; }
.scrub-track { height: 4px; border-radius: 999px; background: rgba(255, 255, 255, 0.24); position: relative; }
.scrub-fill { height: 100%; border-radius: 999px; background: var(--rose); position: relative; }
.scrub-thumb {
  position: absolute;
  right: -5px;
  top: 50%;
  transform: translateY(-50%);
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.5);
}

.nav-arrows {
  position: absolute;
  right: 26px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.arrow-btn, .help-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: rgba(20, 22, 30, 0.85);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.arrow-btn:hover, .help-btn:hover { background: rgba(255, 255, 255, 0.14); }
.arrow-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.help-btn.active { border-color: var(--rose); color: var(--rose); }

.kbd-popover {
  position: absolute;
  right: 84px;
  top: 50%;
  transform: translateY(-50%);
  width: 224px;
  padding: 14px;
  border-radius: 14px;
  background: rgba(18, 20, 27, 0.96);
  border: 1px solid var(--border-strong);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 20;
}
.kbd-head { display: flex; justify-content: space-between; align-items: center; font-size: 13px; margin-bottom: 2px; }
.x-mini { width: 24px; height: 24px; border-radius: 50%; border: none; background: rgba(255, 255, 255, 0.08); color: #fff; cursor: pointer; display: grid; place-items: center; }
.kbd-row { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--text-2); }
.kbd-row kbd { padding: 2px 6px; border-radius: 5px; background: rgba(255, 255, 255, 0.1); border: 1px solid var(--border); color: #fff; font-family: inherit; font-size: 11px; }

.cmt-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(360px, 100vw);
  background: #12141c;
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  z-index: 80;
  box-shadow: -12px 0 40px rgba(0, 0, 0, 0.6);
}
.cmt-head {
  padding: 16px 18px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.x-btn { width: 30px; height: 30px; border-radius: 50%; border: none; background: rgba(255, 255, 255, 0.08); color: #fff; cursor: pointer; display: grid; place-items: center; }
.cmt-body { flex: 1; overflow-y: auto; padding: 14px 18px; display: flex; flex-direction: column; gap: 12px; }
.cmt-empty { text-align: center; color: var(--text-3); padding: 48px 10px; font-size: 13px; }
.cmt-row { padding: 10px 12px; border-radius: 10px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border); }
.cmt-author { font-size: 12px; font-weight: 700; display: flex; justify-content: space-between; color: #fff; margin-bottom: 4px; }
.cmt-author span { font-weight: 400; color: var(--text-3); }
.cmt-row p { font-size: 13px; color: var(--text-2); line-height: 1.5; }
.cmt-foot {
  padding: 12px 14px;
  border-top: 1px solid var(--border);
  display: flex;
  gap: 8px;
}
.cmt-foot input {
  flex: 1;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
  font-size: 13px;
}

@media (max-width: 900px) {
  .shorts-top { padding: 8px 12px 4px; }
  .stage-wrap { padding: 4px 0 0; }
  .phone-frame {
    width: 100%;
    height: 100%;
    border-radius: 0;
    border: none;
  }
  .nav-arrows, .kbd-popover { display: none; }
  .mob-only { display: grid; }
}

.backdrop{position:absolute;width:100%;height:100%;object-fit:cover;filter:blur(68px) brightness(.25);pointer-events:none}
.shorts-top{padding:12px 22px}.channel-strip{gap:16px}
.ch-chip{font-size:15px;border:0;background:none;color:#c9cad3;padding:8px;border-radius:0}
.ch-chip.active{background:transparent;color:white;box-shadow:inset 0 -3px var(--rose)}
.stage-top{align-items:center}.pill-info,.reason-tag,.handle,.music-line{display:none}
.creator-av{display:grid;place-items:center;background:none}
.creator-av .monogram{width:100%;height:100%}.video-meta{gap:8px}
.view-details{display:inline-flex;align-items:center;gap:5px;color:#e2e3e8;font-size:12px}
.meta-bar{justify-content:flex-end}.timecode{margin-top:-23px}
.video-gradient{background:linear-gradient(#0006,transparent 16%,transparent 56%,#000c)}
.video-el::cue{background:#111b;color:white}
@media(max-width:900px){
.backdrop{display:none}.shorts-top{padding:7px 12px;gap:8px}.channel-strip{gap:4px}
.ch-chip{font-size:14px;padding:7px 6px}.shorts-top-right{gap:4px}.shorts-top-right .icon-pill{display:none}
.stage-wrap{padding:0}.stage-top .mob-only,.top-btns [aria-label=刷新推荐]{display:none}
.action-rail{gap:11px}.action-rail .ico{background:#1116}.video-meta{bottom:6px}
}
@media(max-height:660px){.action-rail{gap:4px;bottom:36px}.action-rail .ico,.creator-av{width:31px;height:31px}.creator-av,.view-details,.timecode{display:none}}
</style>
