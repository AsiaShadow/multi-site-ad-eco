<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CAT_LABELS, reelsApi, requestReelsAd, type EcoAd, type ShortVideo } from '../api/client'
import ReelAdCard from '../components/ReelAdCard.vue'
import ReelIcon from '../components/ReelIcon.vue'
import { notify, reelsSession, refreshMe, startLink, unlink } from '../stores/session'

type FeedSlide =
  | { kind: 'video'; key: string; video: ShortVideo }
  | { kind: 'ad'; key: string; ad: EcoAd }

const categories = [
  { key: 'all', label: '推荐' },
  { key: 'sports', label: '运动' },
  { key: 'audio', label: '声学' },
  { key: 'camera', label: '影像' },
  { key: 'outdoor', label: '山野' }
]

const speedOptions = [0.75, 1, 1.25, 1.5, 2]

const category = ref('all')
const videos = ref<ShortVideo[]>([])
const slides = ref<FeedSlide[]>([])
const currentIndex = ref(0)
const loading = ref(true)
const muted = ref(true)
const paused = ref(false)
const videoError = ref(false)
const currentTime = ref(0)
const duration = ref(10)
const playbackRate = ref(1)
const shortcutsOpen = ref(false)
const draggingProgress = ref(false)
const touchOffsetY = ref(0)

const videoEl = ref<HTMLVideoElement | null>(null)
const progressTrackEl = ref<HTMLElement | null>(null)
const progressMemory = new Map<number, number>()
const requestedAdAfterVideoIds = new Set<number>()
let feedSeq = 0
let wheelLock = false
let touchStartY = 0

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

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

async function buildFeed() {
  const seq = ++feedSeq
  loading.value = true
  requestedAdAfterVideoIds.clear()
  videoError.value = false
  try {
    const res = await reelsApi.listVideos(category.value)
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
    currentIndex.value = 0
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
      const ad = await requestReelsAd(800)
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

function saveCurrentVideoProgress() {
  const v = currentVideo.value
  const el = videoEl.value
  if (!v || !el) return
  const pos = Math.floor(el.currentTime || 0)
  progressMemory.set(v.id, el.currentTime || 0)
  if (reelsSession.me.id > 0 && pos > 0) {
    reelsApi.saveProgress(v.id, pos).catch(() => {})
  }
}

function activateCurrentVideo() {
  paused.value = false
  videoError.value = false
  commentOpen.value = false
  const slide = currentSlide.value
  if (!slide || slide.kind !== 'video') {
    if (videoEl.value) videoEl.value.pause()
    return
  }
  const el = videoEl.value
  if (!el) return
  const savedPos = progressMemory.get(slide.video.id) || 0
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
  saveCurrentVideoProgress()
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
    saveCurrentVideoProgress()
  }
}

function toggleMute() {
  muted.value = !muted.value
  if (videoEl.value) videoEl.value.muted = muted.value
}

function cycleSpeed() {
  const idx = speedOptions.indexOf(playbackRate.value)
  const next = speedOptions[(idx + 1) % speedOptions.length]
  playbackRate.value = next
  if (videoEl.value) videoEl.value.playbackRate = next
  notify(`播放速度 ${next}x`, 'info')
}

function seekByDelta(delta: number) {
  const el = videoEl.value
  if (!el) return
  const next = Math.min(duration.value, Math.max(0, el.currentTime + delta))
  el.currentTime = next
  currentTime.value = next
}

function onTimeUpdate() {
  const el = videoEl.value
  if (!el || draggingProgress.value) return
  currentTime.value = el.currentTime
  duration.value = el.duration || currentVideo.value?.durationSec || 10
}

function seekFromClientX(clientX: number) {
  const track = progressTrackEl.value
  const el = videoEl.value
  if (!track || !el || !duration.value) return
  const rect = track.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  const target = ratio * duration.value
  currentTime.value = target
  el.currentTime = target
}

function onProgressPointerDown(e: PointerEvent) {
  draggingProgress.value = true
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  seekFromClientX(e.clientX)
}

function onProgressPointerMove(e: PointerEvent) {
  if (!draggingProgress.value) return
  seekFromClientX(e.clientX)
}

function onProgressPointerUp() {
  draggingProgress.value = false
}

function onWheel(e: WheelEvent) {
  if (commentOpen.value || reelsSession.authOpen || shortcutsOpen.value) return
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
  if (e.ctrlKey || e.metaKey || e.altKey || reelsSession.authOpen) return
  const tag = (e.target as HTMLElement)?.tagName
  if (tag === 'BUTTON' && e.key === ' ') return
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (e.key === 'Escape') {
    shortcutsOpen.value = false
    commentOpen.value = false
    return
  }
  if (e.key === '?') {
    e.preventDefault()
    shortcutsOpen.value = !shortcutsOpen.value
    return
  }
  if (shortcutsOpen.value || commentOpen.value) return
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
  }
}

function onVisibilityChange() {
  const el = videoEl.value
  if (!el) return
  if (document.visibilityState !== 'visible') {
    saveCurrentVideoProgress()
    el.pause()
  } else if (currentSlide.value?.kind === 'video' && !paused.value) {
    el.play().catch(() => {})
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

function handleShare(v: ShortVideo) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(location.href).catch(() => {})
  }
  notify(`已复制《${v.title}》链接`, 'success')
}

async function handleLogout() {
  await reelsApi.logout()
  await refreshMe()
  notify('已退出登录', 'success')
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
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (reelsSession.loaded) buildFeed()
})

watch(
  () => [reelsSession.loaded, reelsSession.me.linked, reelsSession.me.id],
  ([loaded]) => {
    if (loaded) buildFeed()
  }
)

onBeforeUnmount(() => {
  saveCurrentVideoProgress()
  window.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="reels-app" @wheel="onWheel">
    <!-- Left Navigation Rail -->
    <aside class="rail">
      <div class="brand">
        <span class="brand-dot"><ReelIcon name="play" :size="16" /></span>
        <div>
          <div class="brand-name">光年视界</div>
          <div class="brand-sub">REELSHUB</div>
        </div>
      </div>

      <div class="rail-group">
        <div class="rail-label">频道探索</div>
        <button
          v-for="c in categories"
          :key="c.key"
          :class="['rail-item', { active: category === c.key }]"
          @click="selectCategory(c.key)"
        >
          <span>{{ c.label }}</span>
        </button>
      </div>

      <div class="rail-group">
        <div class="rail-label">关联站点</div>
        <a href="/mall/" class="rail-link"><ReelIcon name="bag" :size="15" /> 星选商城</a>
        <a href="/news/" class="rail-link"><ReelIcon name="newspaper" :size="15" /> 潮汐资讯</a>
        <a href="/ads/" class="rail-link"><ReelIcon name="chart" :size="15" /> 聚量智投</a>
      </div>

      <div class="rail-foot">
        <template v-if="reelsSession.me.id > 0">
          <div class="user-card">
            <div class="u-name">{{ reelsSession.me.username }}</div>
            <button v-if="!reelsSession.me.linked" class="btn btn-rose btn-sm full" @click="startLink">
              <ReelIcon name="sparkles" :size="13" /> 关联个性化推荐
            </button>
            <button v-else class="btn btn-glass btn-sm full linked" @click="unlink" title="点击撤回个性化授权">
              <ReelIcon name="check" :size="13" /> 已关联个性化
            </button>
            <button class="btn btn-glass btn-sm full" @click="handleLogout">退出登录</button>
          </div>
        </template>
        <button v-else class="btn btn-rose full" @click="reelsSession.authOpen = true">
          <ReelIcon name="user" :size="14" /> 登录 / 注册
        </button>
      </div>
    </aside>

    <!-- Mobile Top Bar -->
    <header class="mob-bar">
      <strong class="mob-brand">
        <ReelIcon name="play" :size="14" class="mob-play-ico" />
        <span>光年视界</span>
      </strong>
      <div class="mob-cats">
        <button
          v-for="c in categories"
          :key="c.key"
          :class="['mob-cat', { active: category === c.key }]"
          @click="selectCategory(c.key)"
        >
          {{ c.label }}
        </button>
      </div>
      <div class="mob-actions">
        <button
          v-if="reelsSession.me.id > 0 && !reelsSession.me.linked"
          class="btn btn-rose btn-sm"
          @click="startLink"
        >
          关联
        </button>
        <button
          v-else-if="reelsSession.me.id > 0 && reelsSession.me.linked"
          class="btn btn-glass btn-sm linked"
          @click="unlink"
          title="点击撤回授权"
        >
          已关联
        </button>
        <button v-else class="btn btn-rose btn-sm" @click="reelsSession.authOpen = true">
          登录
        </button>
        <button v-if="reelsSession.me.id > 0" class="btn btn-glass btn-sm" @click="handleLogout">
          退出
        </button>
        <a href="/mall/" class="btn btn-glass btn-sm">商城</a>
      </div>
    </header>

    <!-- Center Vertical Cinema Stage -->
    <main
      class="stage-wrap"
      @touchstart.passive="onTouchStart"
      @touchmove.passive="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="touchOffsetY = 0"
    >
      <div v-if="loading" class="phone-frame loading-frame">正在加载视频流…</div>

      <div v-else-if="!currentSlide" class="phone-frame loading-frame">
        <ReelIcon name="alert" :size="26" />
        <p>该频道暂无视频内容</p>
        <button class="btn btn-rose btn-sm" @click="selectCategory('all')">返回推荐流</button>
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
            loop
            :muted="muted"
            @click="togglePlay"
            @loadedmetadata="onLoadedMetadata"
            @timeupdate="onTimeUpdate"
            @error="onVideoError"
          ></video>

          <div class="video-gradient"></div>

          <div v-if="videoError" class="video-err-box">
            <ReelIcon name="alert" :size="24" />
            <p>视频加载受阻，可点击重试或切换下一条</p>
            <button class="btn btn-rose btn-sm" @click="retryVideo">重新加载</button>
          </div>

          <button v-else-if="paused" class="center-play" @click="togglePlay" aria-label="继续播放">
            <ReelIcon name="play" :size="28" />
          </button>

          <!-- Top Controls -->
          <div class="stage-top">
            <span class="pill-info">
              {{ currentIndex + 1 }} / {{ slides.length }} · {{ CAT_LABELS[currentVideo.category] }}
            </span>
            <div class="top-btns">
              <button class="icon-pill mob-only" :disabled="currentIndex === 0" aria-label="上一条" @click="prevSlide">
                <ReelIcon name="up" :size="15" />
              </button>
              <button class="icon-pill mob-only" aria-label="下一条" @click="nextSlide">
                <ReelIcon name="down" :size="15" />
              </button>
              <button class="speed-pill" @click="cycleSpeed" title="切换播放倍速 (快捷键 S)">
                {{ playbackRate }}x
              </button>
              <button class="icon-pill" @click="buildFeed" aria-label="刷新推荐" title="刷新频道内容">
                <ReelIcon name="refresh" :size="15" />
              </button>
              <button class="icon-pill" @click="toggleMute" :aria-label="muted ? '开启声音' : '静音'" :title="muted ? '开启声音 (M)' : '静音 (M)'">
                <ReelIcon :name="muted ? 'volume-off' : 'volume-on'" :size="15" />
              </button>
            </div>
          </div>

          <!-- Right Action Stack -->
          <div class="action-rail">
            <div class="creator-av">
              <img :src="currentVideo.creatorAvatar" :alt="currentVideo.creatorName" />
            </div>

            <button :class="['act-btn', { active: currentVideo.liked }]" aria-label="点赞" @click="handleLike(currentVideo)">
              <span class="ico"><ReelIcon :name="currentVideo.liked ? 'heart-fill' : 'heart'" :size="19" /></span>
              <span>{{ formatNum(currentVideo.likeCount) }}</span>
            </button>

            <button class="act-btn" aria-label="查看评论" @click="openComments(currentVideo)">
              <span class="ico"><ReelIcon name="comment" :size="19" /></span>
              <span>{{ currentVideo.commentCount }}</span>
            </button>

            <button :class="['act-btn', { saved: currentVideo.bookmarked }]" aria-label="收藏" @click="handleBookmark(currentVideo)">
              <span class="ico"><ReelIcon :name="currentVideo.bookmarked ? 'bookmark-fill' : 'bookmark'" :size="19" /></span>
              <span>{{ formatNum(currentVideo.bookmarkCount) }}</span>
            </button>

            <button class="act-btn" aria-label="分享" @click="handleShare(currentVideo)">
              <span class="ico"><ReelIcon name="share" :size="18" /></span>
              <span>{{ formatNum(currentVideo.shareCount) }}</span>
            </button>
          </div>

          <!-- Bottom Metadata + Interactive Scrub Bar -->
          <div class="video-meta">
            <div class="creator-row">
              <strong>{{ currentVideo.creatorName }}</strong>
              <span class="handle">{{ currentVideo.creatorHandle }}</span>
            </div>
            <h2 class="v-title">{{ currentVideo.title }}</h2>
            <p class="v-desc">{{ currentVideo.description }}</p>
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
              @touchstart.stop @touchmove.stop @touchend.stop
              aria-label="播放进度"
              :aria-valuemin="0"
              :aria-valuemax="Math.round(duration)"
              :aria-valuenow="Math.round(currentTime)"
              @pointerdown="onProgressPointerDown"
              @pointermove="onProgressPointerMove"
              @pointerup="onProgressPointerUp"
              @pointercancel="onProgressPointerUp"
            >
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
        <button class="arrow-btn" :disabled="currentIndex === 0" aria-label="上一条" title="上一条 (↑)" @click="prevSlide">
          <ReelIcon name="up" :size="20" />
        </button>
        <button class="arrow-btn" aria-label="下一条" title="下一条 (↓)" @click="nextSlide">
          <ReelIcon name="down" :size="20" />
        </button>
        <button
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
          <button class="x-mini" aria-label="关闭" @click="shortcutsOpen = false">
            <ReelIcon name="close" :size="13" />
          </button>
        </div>
        <div class="kbd-row"><kbd>↑</kbd> / <kbd>↓</kbd><span>切换视频</span></div>
        <div class="kbd-row"><kbd>Space</kbd><span>播放 / 暂停</span></div>
        <div class="kbd-row"><kbd>←</kbd> / <kbd>→</kbd><span>快退 / 快进 2 秒</span></div>
        <div class="kbd-row"><kbd>M</kbd><span>静音切换</span></div>
        <div class="kbd-row"><kbd>S</kbd><span>切换倍速</span></div>
        <div class="kbd-row"><kbd>?</kbd><span>打开 / 关闭帮助</span></div>
      </div>
    </main>

    <!-- Comments Drawer -->
    <aside v-if="commentOpen && currentVideo" class="cmt-drawer" role="dialog" aria-label="评论列表">
      <div class="cmt-head">
        <strong>评论 ({{ currentVideo.commentCount }})</strong>
        <button class="x-btn" aria-label="关闭评论" @click="commentOpen = false">
          <ReelIcon name="close" :size="15" />
        </button>
      </div>
      <div class="cmt-body">
        <div v-if="comments.length === 0" class="cmt-empty">暂无评论，来写下第一条观点</div>
        <div v-for="c in comments" :key="c.id" class="cmt-row">
          <div class="cmt-author">{{ c.authorName }} <span>{{ c.createdAt }}</span></div>
          <p>{{ c.content }}</p>
        </div>
      </div>
      <form class="cmt-foot" @submit.prevent="postComment">
        <input v-model="commentInput" placeholder="发条友善的评论…" />
        <button type="submit" class="btn btn-rose btn-sm" :disabled="commentBusy">发送</button>
      </form>
    </aside>
  </div>
</template>

<style scoped>
.reels-app {
  height: 100vh;
  height: 100dvh;
  display: grid;
  grid-template-columns: 224px 1fr;
  background: radial-gradient(circle at 58% 18%, #161822 0%, #08090c 68%);
}
.rail {
  background: #0e0f14;
  border-right: 1px solid var(--border);
  padding: 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.brand { display: flex; align-items: center; gap: 10px; }
.brand-dot {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: linear-gradient(135deg, #f43f5e, #2dd4bf);
  color: #08090c;
  display: grid;
  place-items: center;
}
.brand-name { font-size: 17px; font-weight: 800; line-height: 1.1; }
.brand-sub { font-size: 10px; letter-spacing: 0.14em; color: var(--text-3); font-weight: 700; }
.rail-group { display: flex; flex-direction: column; gap: 4px; }
.rail-label { font-size: 11px; color: var(--text-3); font-weight: 700; padding: 0 10px; margin-bottom: 4px; letter-spacing: 0.04em; }
.rail-item, .rail-link {
  display: flex;
  align-items: center;
  gap: 9px;
  text-align: left;
  padding: 9px 12px;
  border-radius: 10px;
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}
.rail-item:hover, .rail-link:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
.rail-item.active { background: rgba(244, 63, 94, 0.16); color: #fff; }
.rail-foot { margin-top: auto; }
.user-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px; background: rgba(255,255,255,0.04); border: 1px solid var(--border); }
.u-name { font-size: 13.5px; font-weight: 700; }
.full { width: 100%; }
.linked { color: #34d399; border-color: rgba(52, 211, 153, 0.35); }

.mob-bar { display: none; }

.stage-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24px;
  padding: 18px;
  height: 100vh;
  height: 100dvh;
}
.phone-frame {
  position: relative;
  height: min(92vh, 840px);
  height: min(92dvh, 840px);
  aspect-ratio: 9 / 16;
  max-width: 100%;
  border-radius: 22px;
  overflow: hidden;
  background: #000;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.72);
  transition: transform 0.18s ease-out;
}
.loading-frame {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-2);
}
.video-el { width: 100%; height: 100%; object-fit: cover; cursor: pointer; }
.video-gradient {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(0,0,0,0.46) 0%, transparent 24%, transparent 56%, rgba(0,0,0,0.9) 100%);
}
.video-err-box {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 6;
  background: rgba(8, 9, 12, 0.88);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  font-size: 13px;
}
.mob-only { display: none; }
.center-play {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.2);
  background: rgba(8, 9, 12, 0.56);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
  backdrop-filter: blur(8px);
}
.stage-top {
  position: absolute;
  left: 14px;
  right: 14px;
  top: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  z-index: 5;
}
.pill-info {
  background: rgba(8, 9, 12, 0.48);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255,255,255,0.12);
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
}
.top-btns { display: flex; align-items: center; gap: 6px; }
.speed-pill {
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255,255,255,0.18);
  background: rgba(8, 9, 12, 0.5);
  backdrop-filter: blur(8px);
  color: #fff;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.speed-pill:hover { background: rgba(255,255,255,0.18); }
.icon-pill {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.18);
  background: rgba(8, 9, 12, 0.5);
  backdrop-filter: blur(8px);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.icon-pill:hover:not(:disabled) { background: rgba(255,255,255,0.2); }
.icon-pill:disabled { opacity: 0.35; cursor: not-allowed; }

.action-rail {
  position: absolute;
  right: 12px;
  bottom: 116px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 15px;
  z-index: 5;
}
.creator-av {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid #fff;
}
.creator-av img { width: 100%; height: 100%; object-fit: cover; }
.act-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  text-shadow: 0 1px 4px rgba(0,0,0,0.65);
}
.act-btn .ico {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(8, 9, 12, 0.44);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(255,255,255,0.1);
  display: grid;
  place-items: center;
  transition: transform 0.15s ease, background-color 0.15s ease;
}
.act-btn:hover .ico { transform: scale(1.07); background: rgba(255,255,255,0.18); }
.act-btn.active .ico { color: var(--rose); }
.act-btn.saved .ico { color: #facc15; }

.video-meta {
  position: absolute;
  left: 16px;
  right: 68px;
  bottom: 12px;
  z-index: 5;
}
.creator-row { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.handle { font-size: 12px; color: rgba(255,255,255,0.68); }
.v-title { font-size: 15.5px; font-weight: 800; margin-top: 5px; line-height: 1.35; }
.v-desc { font-size: 12px; color: rgba(255,255,255,0.82); margin-top: 4px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.meta-bar {
  margin-top: 7px;
  width: calc(100% + 52px);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.music-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--cyan);
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.timecode {
  font-size: 11px;
  color: rgba(255,255,255,0.75);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.scrub-hit {
  margin-top: 4px;
  width: calc(100% + 52px);
  padding: 8px 0 4px;
  cursor: pointer;
  touch-action: none;
}
.scrub-track {
  height: 3.5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.25);
  position: relative;
  transition: height 0.14s;
}
.scrub-hit:hover .scrub-track { height: 5px; }
.scrub-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--rose);
  position: relative;
}
.scrub-thumb {
  position: absolute;
  right: -5px;
  top: 50%;
  transform: translateY(-50%) scale(0.8);
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.5);
  transition: transform 0.14s;
}
.scrub-hit:hover .scrub-thumb { transform: translateY(-50%) scale(1.15); }

.nav-arrows {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.arrow-btn, .help-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--panel);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.16s, border-color 0.16s;
}
.arrow-btn:hover:not(:disabled) { background: var(--rose); border-color: var(--rose); }
.arrow-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.help-btn { margin-top: 8px; width: 38px; height: 38px; color: var(--text-2); }
.help-btn:hover, .help-btn.active { background: var(--panel-2); color: #fff; border-color: var(--border-strong); }

.kbd-popover {
  position: fixed;
  right: 22px;
  bottom: 22px;
  width: 230px;
  background: rgba(18, 19, 24, 0.96);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  padding: 14px;
  z-index: 90;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
}
.kbd-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px; }
.x-mini { border: none; background: transparent; color: var(--text-2); cursor: pointer; display: grid; place-items: center; }
.kbd-row { display: flex; justify-content: space-between; align-items: center; color: var(--text-2); }
.kbd-row kbd {
  background: #232632;
  border: 1px solid var(--border-strong);
  color: #fff;
  border-radius: 5px;
  padding: 1px 6px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.cmt-drawer {
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  width: min(360px, 100vw);
  background: #121318;
  border-left: 1px solid var(--border);
  z-index: 80;
  display: flex;
  flex-direction: column;
}
.cmt-head { padding: 16px 18px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
.x-btn { width: 30px; height: 30px; border-radius: 50%; border: none; background: rgba(255,255,255,0.1); color: #fff; display: grid; place-items: center; cursor: pointer; }
.cmt-body { flex: 1; overflow-y: auto; padding: 14px 18px; display: flex; flex-direction: column; gap: 14px; }
.cmt-empty { text-align: center; color: var(--text-3); margin-top: 40px; font-size: 13px; }
.cmt-author { font-size: 12px; font-weight: 700; margin-bottom: 3px; }
.cmt-author span { font-weight: 400; color: var(--text-3); margin-left: 6px; }
.cmt-row p { font-size: 13px; color: #e4e4e7; }
.cmt-foot { padding: 12px 14px; border-top: 1px solid var(--border); display: flex; gap: 8px; }
.cmt-foot input {
  flex: 1;
  background: #08090c;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 8px 14px;
  color: #fff;
  font-size: 13px;
}

@media (max-width: 900px) {
  .reels-app { grid-template-columns: 1fr; }
  .rail, .nav-arrows { display: none; }
  .mob-bar {
    position: fixed;
    left: 0;
    right: 0;
    top: 0;
    height: 52px;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: rgba(8, 9, 12, 0.92);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
  }
  .mob-brand { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; flex-shrink: 0; }
  .mob-play-ico { color: var(--rose); }
  .mob-cats {
    display: flex;
    gap: 4px;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    white-space: nowrap;
    scrollbar-width: none;
  }
  .mob-cats::-webkit-scrollbar { display: none; }
  .mob-cat { border: none; background: transparent; color: var(--text-2); font-size: 12px; font-weight: 700; padding: 4px 7px; cursor: pointer; flex-shrink: 0; }
  .mob-cat.active { color: #fff; border-bottom: 2px solid var(--rose); }
  .mob-actions { display: flex; gap: 5px; flex-shrink: 0; }
  .mob-actions .btn-sm { padding: 5px 8px; font-size: 11px; }
  .mob-only { display: inline-grid; place-items: center; }
  .stage-wrap { padding: 52px 0 0; }
  .phone-frame { width: 100vw; height: calc(100vh - 52px); height: calc(100dvh - 52px); border-radius: 0; border: none; }
}
</style>
