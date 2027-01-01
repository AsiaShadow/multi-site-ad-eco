<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, type ShortVideo } from '../api/client'
import ChannelMark from '../components/ChannelMark.vue'
import CoverImage from '../components/CoverImage.vue'
import LightMark from '../components/LightMark.vue'
import ReelIcon from '../components/ReelIcon.vue'
import SearchSuggest from '../components/SearchSuggest.vue'
import WatchLater from '../components/WatchLater.vue'
import { notify, openPrivacyPanel, reelsSession } from '../stores/session'

const PAGE_SIZE = 16
const searchKey=()=> 'reels_recent_searches_'+(reelsSession.me.id||'guest')

function loadRecentSearches(): string[] {
  try {
    const raw = sessionStorage.getItem(searchKey())
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6) : []
  } catch {
    return []
  }
}

function persistRecentSearches(list: string[]) {
  try {
    sessionStorage.setItem(searchKey(), JSON.stringify(list.slice(0, 6)))
  } catch {
    // ignore
  }
}

const route = useRoute()
const router = useRouter()
const search = ref<HTMLInputElement>()
const suggestRef = ref<InstanceType<typeof SearchSuggest> | null>(null)
const suggestOpen = ref(false)
const recentSearches = ref<string[]>([])
watch(()=>[reelsSession.me.id,reelsSession.historyPaused],()=>{
  recentSearches.value=reelsSession.historyPaused?[]:loadRecentSearches()
  suggestOpen.value=false
},{immediate:true})

const category = computed(() => String(route.query.category || 'all'))
const appliedQuery = computed(() => String(route.query.q || ''))
const sortMode = computed(() => String(route.query.sort || 'recommend'))
const durationMode = computed(() => String(route.query.dur || 'all'))
const library = computed(() =>
  ['later', 'saved'].includes(String(route.query.list)) ? String(route.query.list) : ''
)
const admin = computed(() => reelsSession.me.role === 'ADMIN')
const queryInput = ref('')
const locked = computed(() => Boolean(library.value && !reelsSession.me.id))

const categories: Record<string, string> = {
  all: '全部',
  ...CAT_LABELS,
  audio: '音乐与声音',
  outdoor: '户外'
}

const durationOptions = [
  { key: 'all', label: '全部时长' },
  { key: 'short', label: '1 分钟内' },
  { key: 'medium', label: '1–5 分钟' },
  { key: 'long', label: '5 分钟以上' }
]

const slide = ref(0)
const preview = ref(0)
const visibleCount = ref(PAGE_SIZE)
const heroPortrait = ref(false)
const subBusyHandle = ref('')
let previewTimer = 0

function endPreview() {
  window.clearTimeout(previewTimer)
  preview.value = 0
}

function startPreview(id: number) {
  endPreview()
  if (matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) {
    previewTimer = window.setTimeout(() => {
      preview.value = id
    }, 520)
  }
}

function focusSearch(e: KeyboardEvent) {
  if (
    e.key !== '/' ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    reelsSession.authOpen ||
    document.querySelector('[role=dialog]') ||
    (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
  ) {
    return
  }
  e.preventDefault()
  search.value?.focus()
}

function recordRecentSearch(q: string) {
  const clean = q.trim()
  if (!clean||reelsSession.historyPaused) return
  const next = [clean, ...recentSearches.value.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6)
  recentSearches.value = next
  persistRecentSearches(next)
}

function removeRecentSearch(q: string) {
  recentSearches.value = recentSearches.value.filter((item) => item !== q)
  persistRecentSearches(recentSearches.value)
}

function clearRecentSearches() {
  recentSearches.value = []
  persistRecentSearches([])
}

function filter(changes: Record<string, string | undefined>) {
  visibleCount.value = PAGE_SIZE
  router.push({ path: '/', query: { ...route.query, ...changes } })
}

function submitSearch() {
  const clean = queryInput.value.trim()
  suggestOpen.value = false
  if (clean) recordRecentSearch(clean)
  filter({ q: clean || undefined })
}

function applySuggestedQuery(q: string) {
  queryInput.value = q
  suggestOpen.value = false
  recordRecentSearch(q)
  filter({ q })
}

function onSearchKeyDown(e: KeyboardEvent) {
  if(e.isComposing||e.keyCode===229)return
  if (e.key === 'ArrowDown') {
    suggestOpen.value = true
    if (suggestRef.value?.move(1)) e.preventDefault()
    return
  }
  if (e.key === 'ArrowUp') {
    if (suggestRef.value?.move(-1)) e.preventDefault()
    return
  }
  if (e.key === 'Enter') {
    if (suggestRef.value?.confirmActive()) {
      e.preventDefault()
    }
    return
  }
  if (e.key === 'Escape') {
    if (suggestOpen.value) {
      suggestOpen.value = false
      e.preventDefault()
      return
    }
    if (!e.repeat && (queryInput.value || appliedQuery.value)) {
      clearSearch()
    } else if (!e.repeat) {
      search.value?.blur()
    }
  }
}

function onSearchBlur() {
  window.setTimeout(() => {
    if(document.activeElement!==search.value)suggestOpen.value = false
  }, 120)
}

function clearSearch() {
  queryInput.value = ''
  suggestOpen.value = false
  submitSearch()
  search.value?.focus()
  suggestOpen.value=false
}

const loading = ref(true)
const errorMsg = ref('')
const videos = ref<ShortVideo[]>([])
const hiddenLocalIds = ref<number[]>([])
let fetchSeq = 0

async function loadVideos() {
  const seq = ++fetchSeq
  endPreview()
  slide.value = 0
  visibleCount.value = PAGE_SIZE
  queryInput.value = appliedQuery.value
  if (locked.value) {
    videos.value = []
    loading.value = false
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await reelsApi.listVideos({
      category: category.value,
      list: library.value,
      q: appliedQuery.value
    })
    if (seq !== fetchSeq) return
    videos.value = Array.isArray(res.items) ? res.items : []
  } catch (e: any) {
    if (seq !== fetchSeq) return
    errorMsg.value = e.message || '加载视频列表失败'
    videos.value = []
  } finally {
    if (seq === fetchSeq) loading.value = false
  }
}

const displayVideos = computed(() => {
  const hiddenSet = new Set(hiddenLocalIds.value)
  const list = videos.value.filter((v) => {
    if (hiddenSet.has(v.id)) return false
    if (library.value === 'later' && !v.later) return false
    if (library.value === 'saved' && !v.bookmarked) return false
    const dur = v.durationSec || 0
    if (durationMode.value === 'short' && dur > 60) return false
    if (durationMode.value === 'medium' && (dur <= 60 || dur > 300)) return false
    if (durationMode.value === 'long' && dur <= 300) return false
    return true
  })

  if (sortMode.value === 'latest') {
    return [...list].sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt.replace(' ', 'T')) : a.id
      const tb = b.createdAt ? Date.parse(b.createdAt.replace(' ', 'T')) : b.id
      return tb - ta || b.id - a.id
    })
  }
  if (sortMode.value === 'popular') {
    return [...list].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0) || b.id - a.id)
  }
  if (sortMode.value === 'liked') {
    return [...list].sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0) || b.id - a.id)
  }
  return list
})

const browse = computed(
  () =>
    !library.value &&
    !appliedQuery.value &&
    category.value === 'all' &&
    sortMode.value === 'recommend' &&
    durationMode.value === 'all'
)

// 动态精选轮播：优先各分区高热代表作，最多 5 条，完全基于真实返回视频（无硬编码 ID）
const features = computed<ShortVideo[]>(() => {
  const pool = displayVideos.value
  if (pool.length === 0) return []
  const picked: ShortVideo[] = []
  const seenCat = new Set<string>()
  const seenId = new Set<number>()
  const ranked = [...pool].sort(
    (a, b) => (b.viewCount || 0) + (b.likeCount || 0) * 6 - ((a.viewCount || 0) + (a.likeCount || 0) * 6)
  )
  for (const v of ranked) {
    if (!seenCat.has(v.category)) {
      picked.push(v)
      seenCat.add(v.category)
      seenId.add(v.id)
    }
    if (picked.length >= 4) break
  }
  for (const v of pool) {
    if (picked.length >= 5) break
    if (!seenId.has(v.id)) {
      picked.push(v)
      seenId.add(v.id)
    }
  }
  return picked
})

const hero = computed(() =>
  browse.value && features.value.length > 0
    ? features.value[slide.value % features.value.length]
    : undefined
)

watch(
  () => hero.value?.id,
  () => {
    heroPortrait.value = false
  }
)

function onHeroImgLoad(e: Event) {
  const img = e.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  heroPortrait.value = img.naturalHeight > img.naturalWidth * 1.06
}

function step(n: number) {
  if (features.value.length <= 1) return
  slide.value = (slide.value + n + features.value.length) % features.value.length
}

let heroTouchX = 0
let heroTouchY = 0
function onHeroTouchStart(e: TouchEvent) {
  const t = e.touches[0]
  if (!t) return
  heroTouchX = t.clientX
  heroTouchY = t.clientY
}
function onHeroTouchEnd(e: TouchEvent) {
  if (features.value.length <= 1) return
  const t = e.changedTouches[0]
  if (!t) return
  const dx = t.clientX - heroTouchX
  const dy = t.clientY - heroTouchY
  if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    step(dx < 0 ? 1 : -1)
  }
}

const results = computed(() => displayVideos.value.filter((v) => v !== hero.value))
const visibleResults = computed(() => results.value.slice(0, visibleCount.value))
const hasMore = computed(() => results.value.length > visibleResults.value.length)

interface CreatorSpotlight {
  name: string
  handle: string
  category: string
  count: number
  totalViews: number
  subscribed: boolean
  sampleVideoId: number
}

const rail=ref<HTMLElement|null>(null)
function slideCreators(direction:number){
  const el=rail.value
  if(!el)return
  const end=el.scrollWidth-el.clientWidth
  const step=Math.max(240,el.clientWidth-80)
  const left=direction===1&&el.scrollLeft>=end-2?0:direction===-1&&el.scrollLeft<=2?end:el.scrollLeft+direction*step
  el.scrollTo({left,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
}
const creatorSpotlights = computed<CreatorSpotlight[]>(() => {
  if (!browse.value || videos.value.length === 0) return []
  const map = new Map<string, CreatorSpotlight>()
  for (const v of videos.value) {
    if (!v.creatorHandle) continue
    const cur = map.get(v.creatorHandle)
    if (cur) {
      cur.count += 1
      cur.totalViews += v.viewCount || 0
      if (v.subscribed) cur.subscribed = true
    } else {
      map.set(v.creatorHandle, {
        name: v.creatorName,
        handle: v.creatorHandle,
        category: v.category,
        count: 1,
        totalViews: v.viewCount || 0,
        subscribed: Boolean(v.subscribed),
        sampleVideoId: v.id
      })
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.totalViews - a.totalViews)
    .slice(0, 10)
})

const heading = computed(() =>
  library.value === 'later'
    ? '稍后观看'
    : library.value === 'saved'
      ? '我的收藏'
      : appliedQuery.value
        ? `搜索「${appliedQuery.value}」`
        : category.value === 'all'
          ? '为你推荐'
          : categories[category.value] || CAT_LABELS[category.value]
)

const resume = computed(() => {
  if (!browse.value || reelsSession.historyPaused) return null
  for (const h of reelsSession.recentHistory) {
    const v = videos.value.find((item) => item.id === h.id)
    if (h.available && v && h.position > 0 && h.position < v.durationSec - 1) {
      return { ...v, lastPositionSec: h.position }
    }
  }
  return null
})

const activeFilterChips = computed(() => {
  const chips: Array<{ key: string; label: string; clear: () => void }> = []
  if (appliedQuery.value) {
    chips.push({
      key: 'q',
      label: `关键词：${appliedQuery.value}`,
      clear: () => {
        queryInput.value = ''
        filter({ q: undefined })
      }
    })
  }
  if (category.value !== 'all') {
    chips.push({
      key: 'category',
      label: `分区：${categories[category.value] || CAT_LABELS[category.value] || category.value}`,
      clear: () => filter({ category: undefined })
    })
  }
  if (durationMode.value !== 'all') {
    const label = durationOptions.find((d) => d.key === durationMode.value)?.label || durationMode.value
    chips.push({
      key: 'dur',
      label: `时长：${label}`,
      clear: () => filter({ dur: undefined })
    })
  }
  return chips
})

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function formatViews(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万次观看`
  return `${n || 0}次观看`
}

function channelPath(handle: string): string {
  return `/channel/${encodeURIComponent(handle)}`
}

async function toggleCreatorSub(c: CreatorSpotlight) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后订阅创作者', 'info')
    return
  }
  if (subBusyHandle.value === c.handle) return
  subBusyHandle.value = c.handle
  try {
    const res = await reelsApi.toggleSubscribe(c.sampleVideoId)
    for (const v of videos.value) {
      if (v.creatorHandle === c.handle) v.subscribed = res.subscribed
    }
    notify(res.subscribed ? `已订阅 ${c.name}` : `已取消订阅 ${c.name}`, 'success')
  } catch (e: any) {
    notify(e.message || '订阅操作失败', 'error')
  } finally {
    subBusyHandle.value = ''
  }
}

async function removeSaved(v: ShortVideo) {
  try {
    v.bookmarked = (await reelsApi.toggleBookmark(v.id)).bookmarked
    notify('已移出收藏', 'success')
  } catch (e: any) {
    notify(e.message || '移出失败', 'error')
  }
}

async function handleHide(v: ShortVideo) {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后使用不感兴趣反馈', 'info')
    return
  }
  if (!hiddenLocalIds.value.includes(v.id)) {
    hiddenLocalIds.value = [...hiddenLocalIds.value, v.id]
  }
  try {
    const res = await reelsApi.toggleHide(v.id)
    if (res.hidden) {
      notify(`已减少《${v.title}》同类推荐`, 'info', {
        label: '撤销',
        onClick: async () => {
          try {
            await reelsApi.toggleHide(v.id)
            hiddenLocalIds.value = hiddenLocalIds.value.filter((id) => id !== v.id)
            notify('已撤销屏蔽', 'success')
          } catch (err: any) {
            notify(err.message || '撤销失败', 'error')
          }
        }
      })
    } else {
      hiddenLocalIds.value = hiddenLocalIds.value.filter((id) => id !== v.id)
    }
  } catch (e: any) {
    hiddenLocalIds.value = hiddenLocalIds.value.filter((id) => id !== v.id)
    notify(e.message || '反馈失败', 'error')
  }
}

watch(
  () => [reelsSession.loaded, reelsSession.me.id, category.value, appliedQuery.value, library.value],
  ([loaded, uid], prev) => {
    if (uid !== prev?.[1]) hiddenLocalIds.value = []
    if (loaded) loadVideos()
  },
  { immediate: true }
)

let returnFocusBeforePrivacy: HTMLElement | null = null
function onPrivacyOpened() {
  const active = document.activeElement
  returnFocusBeforePrivacy = active instanceof HTMLElement ? active : null
}
function onPrivacyClosed() {
  const target = returnFocusBeforePrivacy
  returnFocusBeforePrivacy = null
  if (target && document.contains(target)) {
    window.requestAnimationFrame(() => {
      if (document.contains(target)) target.focus({ preventScroll: true })
    })
  }
}

onMounted(() => {
  window.addEventListener('keydown', focusSearch)
  window.addEventListener('privacy-opened', onPrivacyOpened)
  window.addEventListener('open-privacy', onPrivacyOpened)
  window.addEventListener('privacy-closed', onPrivacyClosed)
})
onBeforeUnmount(() => {
  endPreview()
  window.removeEventListener('keydown', focusSearch)
  window.removeEventListener('privacy-opened', onPrivacyOpened)
  window.removeEventListener('open-privacy', onPrivacyOpened)
  window.removeEventListener('privacy-closed', onPrivacyClosed)
})
</script>

<template>
  <main class="discover">
    <header>
      <router-link class="mobile" to="/"><LightMark /></router-link>
      <div class="search-shell">
        <form role="search" @submit.prevent="submitSearch">
          <ReelIcon name="search" :size="20" />
          <input
            ref="search"
            v-model="queryInput"
            :placeholder="library ? '在片单内搜索' : '搜索视频、创作者或话题'"
            aria-label="搜索视频"
            aria-autocomplete="list"
            :aria-expanded="suggestOpen"
            autocomplete="off"
            maxlength="100"
            @focus="suggestOpen = true"
            @input="suggestOpen = true"
            @blur="onSearchBlur"
            @keydown="onSearchKeyDown"
          />
          <button
            v-if="queryInput || appliedQuery"
            type="button"
            class="clear-x"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            <ReelIcon name="close" :size="14" />
          </button>
          <kbd v-else>/</kbd>
          <button type="submit" class="submit">搜索</button>
        </form>
        <SearchSuggest
          ref="suggestRef"
          :open="suggestOpen"
          :query="queryInput"
          :videos="videos"
          :recent="recentSearches"
          @select-query="applySuggestedQuery"
          @open-video="(id) => { suggestOpen = false; router.push('/watch/' + id) }"
          @open-channel="(handle) => { suggestOpen = false; router.push(channelPath(handle)) }"
          @remove-recent="removeRecentSearch"
          @clear-recent="clearRecentSearches"
          @close="suggestOpen = false"
        />
      </div>
      <div class="actions">
        <button
          type="button"
          class="btn btn-glass mob-privacy"
          aria-label="隐私与推荐设置"
          title="隐私与推荐设置"
          @click="openPrivacyPanel"
        >
          <ReelIcon name="shield" :size="16" />
        </button>
        <router-link :to="admin ? '/review' : '/studio'" class="btn btn-rose publish">
          <ReelIcon :name="admin ? 'shield' : 'plus'" :size="18" />
          <span>{{ admin ? '审核作品' : '发布视频' }}</span>
        </router-link>
        <button v-if="!reelsSession.me.id" class="btn btn-glass" @click="reelsSession.authOpen = true">
          <ReelIcon name="user" />登录
        </button>
        <router-link v-else to="/history" aria-label="我的账户">
          <ChannelMark :name="reelsSession.me.username" category="camera" />
        </router-link>
      </div>
    </header>

    <div v-if="loading" class="skeleton-wrap" aria-label="加载视频中">
      <div class="skeleton"></div>
      <div class="sk-grid">
        <div v-for="n in 8" :key="n" class="sk-card"></div>
      </div>
    </div>

    <div v-else-if="locked" class="state">
      <ReelIcon name="lock" :size="32" />
      <h2>{{ heading }}</h2>
      <p>登录后即可跨设备同步稍后观看与收藏片单</p>
      <button class="btn btn-rose" @click="reelsSession.authOpen = true">登录光年视界</button>
    </div>

    <div v-else-if="errorMsg" class="state">
      <ReelIcon name="alert" :size="28" />
      <p>{{ errorMsg }}</p>
      <button class="btn btn-glass" @click="loadVideos">重试</button>
    </div>

    <template v-else>
      <!-- Dynamic Hero Spotlight (landscape & portrait cover aware) -->
      <section
        v-if="hero"
        :class="['hero', { 'hero-portrait': heroPortrait }]"
        aria-label="精选轮播"
        @keydown.left.prevent="step(-1)"
        @keydown.right.prevent="step(1)"
        @touchstart.passive="onHeroTouchStart"
        @touchend="onHeroTouchEnd"
      >
        <img
          v-if="heroPortrait"
          :key="'bg-' + hero.id"
          :src="hero.posterUrl"
          alt=""
          aria-hidden="true"
          class="hero-ambient"
        />
        <img
          :key="hero.id"
          :src="hero.posterUrl"
          alt=""
          fetchpriority="high"
          class="hero-img"
          @load="onHeroImgLoad"
        />
        <div class="spot">
          <div class="label">
            <ReelIcon name="sparkles" :size="17" />
            <span>光年精选</span>
            <b>/</b>
            <span>{{ categories[hero.category] || CAT_LABELS[hero.category] }}</span>
            <span v-if="hero.reason" class="hero-reason">{{ hero.reason }}</span>
          </div>
          <h1>
            <router-link :to="'/watch/' + hero.id">{{ hero.title }}</router-link>
          </h1>
          <p class="hero-meta">
            <router-link :to="channelPath(hero.creatorHandle)" class="hero-creator">
              {{ hero.creatorName }}
            </router-link>
            <span>·</span>
            <span>{{ formatViews(hero.viewCount) }}</span>
            <span>·</span>
            <span>{{ formatDuration(hero.durationSec) }}</span>
          </p>
          <div class="cta">
            <router-link class="play" :to="'/watch/' + hero.id">
              <ReelIcon name="play" :size="21" />
              <span>立即播放</span>
            </router-link>
            <WatchLater :video="hero" class="hero-save" label />
            <router-link :to="channelPath(hero.creatorHandle)" class="hero-ch-btn">
              创作者频道
            </router-link>
          </div>
        </div>
        <div v-if="features.length > 1" class="paging">
          <span class="slide-count" aria-live="polite">{{ (slide % features.length) + 1 }} / {{ features.length }}</span>
          <button aria-label="上一部精选" class="arr" @click="step(-1)">
            <ReelIcon name="arrow-left" />
          </button>
          <button
            v-for="(v, i) in features"
            :key="v.id"
            :aria-label="v.title"
            :aria-pressed="hero.id === v.id"
            class="dot"
            @click="slide = i"
          ></button>
          <button aria-label="下一部精选" class="arr" @click="step(1)">
            <ReelIcon name="arrow-right" />
          </button>
        </div>
      </section>

      <!-- Continue Watching Banner -->
      <router-link
        v-if="resume"
        :to="'/watch/' + resume.id + '?t=' + resume.lastPositionSec"
        class="resume"
      >
        <ReelIcon name="history" :size="19" />
        <strong>继续观看</strong>
        <span>{{ resume.title }}</span>
        <em class="resume-pos">{{ formatDuration(resume.lastPositionSec) }} / {{ formatDuration(resume.durationSec) }}</em>
        <ReelIcon name="arrow-right" />
      </router-link>

      <!-- Active Creators Discovery Strip (derived strictly from live API videos) -->
      <section v-if="creatorSpotlights.length >= 2" class="creator-rail" aria-label="活跃创作者">
        <div class="rail-head">
          <span class="rail-title"><ReelIcon name="users" :size="15" />活跃创作者</span>
          <router-link to="/subscriptions" class="rail-more">
            <span>管理订阅</span>
            <ReelIcon name="arrow-right" :size="13" />
          </router-link>
          <button class="rail-action" aria-label="上一组创作者" @click="slideCreators(-1)"><ReelIcon name="arrow-left" :size="14"/></button>
          <button class="rail-action" aria-label="下一组创作者" @click="slideCreators(1)"><ReelIcon name="arrow-right" :size="14"/></button>
        </div>
        <div class="rail-scroll" ref="rail">
          <div v-for="c in creatorSpotlights" :key="c.handle" class="creator-pill">
            <router-link :to="channelPath(c.handle)" class="cp-link">
              <ChannelMark :name="c.name" :category="c.category" class="cp-av" />
              <div class="cp-copy">
                <strong>{{ c.name }}</strong>
                <small>{{ c.count }} 支视频 · {{ formatViews(c.totalViews) }}</small>
              </div>
            </router-link>
            <button
              type="button"
              :class="['cp-sub', { subscribed: c.subscribed }]"
              :disabled="subBusyHandle === c.handle"
              @click="toggleCreatorSub(c)"
            >
              {{ c.subscribed ? '已订阅' : '+ 订阅' }}
            </button>
          </div>
        </div>
      </section>

      <!-- Category, Duration & Sort Toolbar -->
      <div class="toolbar">
        <h2>
          {{ heading }}
          <small>{{ results.length }}</small>
        </h2>
        <div class="filters" data-testid="home-channel-filters" aria-label="按分类筛选">
          <button
            v-for="(name, key) in categories"
            :key="key"
            :data-testid="`cat-chip-${key}`"
            :aria-pressed="category === key"
            @click="filter({ category: key === 'all' ? undefined : key })"
          >
            {{ name }}
          </button>
        </div>
        <div class="tool-selects">
          <select
            aria-label="视频排序"
            :value="sortMode"
            @change="filter({ sort: ($event.target as HTMLSelectElement).value })"
          >
            <option value="recommend">{{ library ? '最近添加' : '推荐排序' }}</option>
            <option value="latest">最新发布</option>
            <option value="popular">最多播放</option>
            <option value="liked">最多点赞</option>
          </select>
        </div>
      </div>

      <!-- Quick Duration Filter Pills (one-tap touch & keyboard friendly) -->
      <div class="dur-strip" role="group" aria-label="快速按时长筛选">
        <button
          v-for="d in durationOptions"
          :key="d.key"
          type="button"
          :data-testid="`dur-chip-${d.key}`"
          :class="['dur-pill', { active: durationMode === d.key }]"
          :aria-pressed="durationMode === d.key"
          @click="filter({ dur: d.key === 'all' ? undefined : d.key })"
        >
          {{ d.label }}
        </button>
      </div>

      <!-- Active Filter Chips -->
      <div v-if="activeFilterChips.length > 0" class="active-chips" aria-label="已选筛选条件">
        <button
          v-for="chip in activeFilterChips"
          :key="chip.key"
          type="button"
          class="af-chip"
          @click="chip.clear"
        >
          <span>{{ chip.label }}</span>
          <ReelIcon name="close" :size="12" />
        </button>
        <button
          v-if="activeFilterChips.length > 1"
          type="button"
          class="af-reset"
          @click="queryInput = ''; filter({ category: undefined, q: undefined, dur: undefined, sort: undefined })"
        >
          清除全部筛选
        </button>
      </div>

      <!-- Video Discovery Grid -->
      <template v-if="results.length">
        <section class="grid">
          <article v-for="v in visibleResults" :key="v.id" class="v-card">
            <div class="frame" @mouseenter="startPreview(v.id)" @mouseleave="endPreview">
              <router-link :to="'/watch/' + v.id" :aria-label="'播放 ' + v.title" class="frame-link">
                <CoverImage :src="v.posterUrl" :alt="v.title" />
                <video
                  v-if="preview === v.id"
                  :src="v.videoUrl"
                  muted
                  playsinline
                  autoplay
                  loop
                  disablepictureinpicture
                ></video>
                <span v-if="!v.posterUrl?.includes('/motion-')" class="cat-badge">{{ CAT_LABELS[v.category] || v.category }}</span>
                <span
                  v-if="v.lastPositionSec && v.lastPositionSec > 0 && v.lastPositionSec < v.durationSec - 1 && !reelsSession.historyPaused"
                  class="watched-tag"
                >
                  看到 {{ formatDuration(v.lastPositionSec) }}
                </span>
                <span class="stamp">{{ formatDuration(v.durationSec) }}</span>
                <i
                  v-if="v.lastPositionSec && !reelsSession.historyPaused"
                  :style="{ width: Math.min(100, (v.lastPositionSec * 100) / Math.max(1, v.durationSec)) + '%' }"
                ></i>
              </router-link>
              <WatchLater :video="v" class="corner" />
            </div>

            <div class="caption">
              <router-link :to="channelPath(v.creatorHandle)" :aria-label="`${v.creatorName} 的频道`">
                <ChannelMark :name="v.creatorName" :category="v.category" />
              </router-link>
              <div class="copy">
                <router-link class="v-title" :to="'/watch/' + v.id" :title="v.title">
                  {{ v.title }}
                </router-link>
                <p class="card-sub">
                  <router-link :to="channelPath(v.creatorHandle)" class="creator-link">
                    {{ v.creatorName }}
                  </router-link>
                  <span>·</span>
                  <span>{{ formatViews(v.viewCount) }}</span>
                  <span v-if="v.reason && !library" class="reason-dot">· {{ v.reason }}</span>
                </p>
              </div>
              <button
                v-if="!library"
                class="minimal"
                aria-label="不感兴趣"
                title="不感兴趣"
                @click="handleHide(v)"
              >
                <ReelIcon name="eye-off" />
              </button>
              <button
                v-else-if="library === 'saved'"
                class="minimal"
                aria-label="移出收藏"
                @click="removeSaved(v)"
              >
                <ReelIcon name="bookmark-fill" />
              </button>
            </div>
          </article>
        </section>

        <!-- Smooth 50+ Video Load-More Bar -->
        <div v-if="hasMore" class="pager-bar">
          <span class="pager-info">已展示 {{ visibleResults.length }} / {{ results.length }} 支视频</span>
          <div class="pager-acts">
            <button type="button" class="btn btn-glass" @click="visibleCount += PAGE_SIZE">
              <ReelIcon name="chevron-down" :size="15" />
              <span>加载更多（+{{ Math.min(PAGE_SIZE, results.length - visibleResults.length) }}）</span>
            </button>
            <button
              v-if="results.length - visibleResults.length > PAGE_SIZE"
              type="button"
              class="btn btn-outline btn-sm"
              @click="visibleCount = results.length"
            >
              展开全部
            </button>
          </div>
        </div>
      </template>

      <div v-else class="state">
        <ReelIcon :name="library ? 'bookmark' : 'search'" :size="32" />
        <h3>{{ library && !appliedQuery && category === 'all' ? '片单还是空的' : '没有找到匹配的视频' }}</h3>
        <button
          v-if="durationMode !== 'all' || appliedQuery || category !== 'all'"
          type="button"
          class="btn btn-glass"
          @click="filter({ category: undefined, q: undefined, dur: undefined, sort: undefined })"
        >
          重置筛选条件
        </button>
        <router-link v-else class="btn btn-glass" to="/">浏览全部推荐</router-link>
      </div>
    </template>
  </main>
</template>

<style scoped>
.discover {
  max-width: 1650px;
  margin: auto;
  padding: 0 clamp(20px, 2.5vw, 52px) 60px;
}
header,
form,
.actions,
.toolbar,
.filters,
.cta,
.label,
.play,
.paging,
.resume,
.caption {
  display: flex;
  align-items: center;
}
header {
  height: 78px;
  justify-content: space-between;
  gap: 20px;
}
.mobile {
  display: none;
}
button,
select {
  cursor: pointer;
  border: 0;
  background: none;
  color: inherit;
}
.search-shell {
  position: relative;
  width: min(48vw, 585px);
}
form {
  background: #1c1d23;
  border: 1px solid #ffffff1c;
  border-radius: 24px;
  height: 43px;
  padding: 0 4px 0 16px;
  gap: 10px;
  color: #abadb6;
  width: 100%;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}
form:focus-within {
  border-color: #ff6a7f;
  box-shadow: 0 0 0 3px rgba(250, 64, 89, 0.16);
}
input {
  min-width: 0;
  flex: 1;
  outline: 0;
  background: none;
  border: none;
  font-size: 14px;
  color: white;
}
input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.clear-x {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #b7b8c4;
}
.clear-x:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
kbd {
  color: #a6a7b0;
  border: 1px solid #ffffff35;
  border-radius: 5px;
  padding: 1px 6px;
}
.submit {
  font-size: 14px;
  font-weight: 600;
  padding: 0 19px;
  background: #2d2e35;
  color: #eee;
  height: 33px;
  border-radius: 18px;
}
.submit:hover,
.minimal:hover,
.filters button:hover {
  background: #383940;
  color: white;
}
.actions {
  gap: 14px;
}
.actions .btn {
  height: 38px;
  font-size: 14px;
}
.mob-privacy {
  display: none;
}

/* Skeleton */
.skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.sk-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
}
.sk-card {
  aspect-ratio: 16 / 10;
  border-radius: 14px;
  background: linear-gradient(110deg, #16171d 30%, #20222b 50%, #16171d 70%);
}

/* Hero Spotlight */
.hero,
.skeleton {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 20px;
  background: #15161a;
  height: clamp(254px, 22vw, 356px);
  display: flex;
  align-items: center;
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.hero-ambient {
  position: absolute;
  inset: -12%;
  width: 124%;
  height: 124%;
  max-width: none;
  object-fit: cover;
  filter: blur(32px) brightness(0.42) saturate(1.25);
  z-index: -3;
}
.hero-img {
  position: absolute;
  inset: 0 0 0 auto;
  width: 78%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 48%;
  z-index: -2;
}
.hero.hero-portrait .hero-img {
  width: auto;
  right: 8%;
  left: auto;
  object-fit: contain;
}
.hero:before {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, #131419 0%, #131419 24%, #131419e6 38%, #13141955 66%, transparent 92%),
    linear-gradient(0deg, #0d0e1399, transparent 58%);
  z-index: -1;
}
.spot {
  padding-left: 4%;
  max-width: min(640px, 68%);
  color: white;
}
.label {
  color: #ff8896;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.6px;
  flex-wrap: wrap;
}
.label b {
  font-weight: 400;
  color: #ffffff55;
}
.hero-reason {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.16);
  color: #5eead4;
  font-size: 11.5px;
  font-weight: 600;
}
h1 {
  font-size: clamp(24px, 2.5vw, 38px);
  letter-spacing: 0.01em;
  line-height: 1.28;
  margin: 12px 0 10px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.hero-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13.5px;
  color: #d8d8e0;
}
.hero-creator {
  font-weight: 600;
  color: #fff;
}
.hero-creator:hover {
  color: #ff8896;
}
.cta {
  gap: 10px;
  margin-top: 22px;
  flex-wrap: wrap;
}
.play,
.hero-save,
.hero-ch-btn {
  height: 40px;
  padding: 0 18px;
  gap: 6px;
  border-radius: 24px;
  font-size: 14px;
  display: inline-flex;
  align-items: center;
}
.play {
  background: white;
  color: #121317;
  font-weight: 700;
  padding-left: 14px;
}
.play:hover {
  background: #ffe2df;
}
.hero-ch-btn {
  background: rgba(255, 255, 255, 0.09);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #f4f4f6;
  font-weight: 600;
}
.hero-ch-btn:hover {
  background: rgba(255, 255, 255, 0.16);
}
.paging {
  position: absolute;
  bottom: 18px;
  right: 22px;
  gap: 4px;
}
.slide-count {
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.78);
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(15, 16, 22, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.14);
  margin-right: 4px;
}
.arr {
  border-radius: 50%;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  margin: 0 6px;
  background: #15151b99;
  border: 1px solid #ffffff35;
  backdrop-filter: blur(10px);
}
.arr:hover {
  background: #fa4059;
}
.dot {
  padding: 13px 2px;
}
.dot:after {
  display: block;
  content: '';
  background: #ffffff82;
  width: 7px;
  height: 7px;
  border-radius: 8px;
  transition: width 0.2s;
}
.dot[aria-pressed='true']:after {
  background: white;
  width: 22px;
}

/* Continue watching */
.resume {
  gap: 10px;
  padding: 12px 16px;
  border-radius: 12px;
  background: #1a1c23;
  border: 1px solid var(--border);
  margin-top: 14px;
  font-size: 13.5px;
}
.resume:hover {
  border-color: rgba(250, 64, 89, 0.45);
}
.resume strong {
  color: #ff8896;
  flex-shrink: 0;
}
.resume span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  color: #e4e4ec;
}
.resume-pos {
  font-style: normal;
  font-size: 12px;
  color: #a6a7b1;
  font-variant-numeric: tabular-nums;
}

/* Creator Discovery Rail */
.creator-rail {
  margin-top: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rail-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.rail-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 700;
  color: #d4d4dc;
}
.rail-action{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:1px solid var(--border);background:var(--surface,#1a1b21);color:#dfdfe8;margin-left:7px}
.rail-action:hover{color:white;background:#343540}
.rail-more {
  margin-left:auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: #a6a7b1;
}
.rail-more:hover {
  color: #fff;
}
.rail-scroll {
  scroll-snap-type:x proximity;
  display: flex;
  gap: 10px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
}
.rail-scroll::-webkit-scrollbar {
  display: none;
}
.creator-pill {
  scroll-snap-align:start;
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 9px;
  border-radius: 14px;
  background: #17181f;
  border: 1px solid var(--border);
  transition: border-color 0.16s ease;
}
.creator-pill:hover {
  border-color: rgba(255, 255, 255, 0.22);
}
.cp-link {
  display: flex;
  align-items: center;
  gap: 9px;
}
.cp-av {
  width: 34px;
  height: 34px;
  font-size: 13px;
}
.cp-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cp-copy strong {
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  line-height: 1.25;
}
.cp-copy small {
  margin-left: 0;
  font-size: 11.5px;
  color: #9e9fa9;
}
.cp-sub {
  height: 27px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(250, 64, 89, 0.16);
  color: #ff8896;
  font-size: 12px;
  font-weight: 700;
}
.cp-sub:hover {
  background: var(--rose);
  color: #fff;
}
.cp-sub.subscribed {
  background: rgba(255, 255, 255, 0.08);
  color: #c9cad4;
}

/* Toolbar */
.toolbar {
  gap: 16px;
  margin: 24px 0 18px;
  flex-wrap: wrap;
}
h2 {
  font-size: 21px;
  letter-spacing: 0.3px;
}
h2 small {
  margin-left: 7px;
  font-size: 14px;
  color: #9e9fa9;
  font-weight: 500;
}
.filters {
  gap: 8px;
  overflow: auto;
  scrollbar-width: none;
}
.filters button {
  flex: none;
  line-height: 34px;
  height: 34px;
  padding: 0 16px;
  background: #202128;
  color: #dddde2;
  border-radius: 20px;
  font-size: 13.5px;
  font-weight: 500;
}
.filters button[aria-pressed='true'] {
  background: #fafafa;
  color: #17181e;
  font-weight: 700;
}
.tool-selects {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.tool-selects select {
  height: 34px;
  padding: 0 12px;
  border-radius: 18px;
  background: #1a1b22;
  border: 1px solid var(--border);
  color: #d2d3dc;
  font-size: 13px;
}

/* Active Filter Chips */
.active-chips {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: -6px 0 16px;
}
.af-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(250, 64, 89, 0.14);
  border: 1px solid rgba(250, 64, 89, 0.35);
  color: #ffd0d7;
  font-size: 12px;
  font-weight: 600;
}
.af-chip:hover {
  background: rgba(250, 64, 89, 0.24);
  color: #fff;
}
.af-reset {
  padding: 4px 8px;
  font-size: 12px;
  color: #a6a7b1;
}
.af-reset:hover {
  color: #fff;
}
.dur-strip {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 14px;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.dur-strip::-webkit-scrollbar {
  display: none;
}
.dur-pill {
  flex: none;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dur-pill:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.dur-pill.active {
  background: rgba(250, 64, 89, 0.16);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}
.dur-pill:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}

/* Video Grid */
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 28px 20px;
}
.frame {
  aspect-ratio: 16 / 9;
  position: relative;
  border-radius: 14px;
  overflow: hidden;
  background: #181920;
  border: 1px solid rgba(255, 255, 255, 0.06);
  isolation: isolate;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.v-card:hover .frame {
  border-color: rgba(255, 255, 255, 0.2);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.36);
}
.frame-link,
.frame video {
  width: 100%;
  height: 100%;
  display: block;
}
.frame video {
  position: absolute;
  inset: 0;
  z-index: 2;
  object-fit: contain;
  background: #090909d6;
}
.v-card:hover :deep(.cover-fg) {
  transform: scale(1.04);
}
.frame i {
  position: absolute;
  bottom: 0;
  left: 0;
  z-index: 3;
  height: 3px;
  background: var(--rose);
}
.cat-badge {
  position: absolute;
  left: 9px;
  top: 9px;
  z-index: 3;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(8, 9, 12, 0.72);
  color: #e8e8f0;
  font-size: 11px;
  font-weight: 600;
  backdrop-filter: blur(6px);
}
.watched-tag {
  position: absolute;
  left: 9px;
  bottom: 9px;
  z-index: 3;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(250, 64, 89, 0.88);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
}
.v-card {
  transition: transform 0.2s ease;
}
.v-card:hover {
  transform: translateY(-2px);
}
.frame-link:focus-visible,
.v-title:focus-visible,
.filters button:focus-visible,
.tool-selects select:focus-visible,
.cp-link:focus-visible,
.cp-sub:focus-visible,
.rail-action:focus-visible,
.af-chip:focus-visible,
.arr:focus-visible,
.dot:focus-visible,
.play:focus-visible,
.resume:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}
.stamp {
  position: absolute;
  bottom: 9px;
  right: 9px;
  z-index: 3;
  padding: 3px 6px;
  background: #08090cd9;
  border-radius: 5px;
  font: 700 11.5px/1.2 var(--font);
  font-variant-numeric: tabular-nums;
  color: white;
}
.corner {
  position: absolute;
  right: 9px;
  top: 9px;
  z-index: 4;
}
.caption {
  align-items: flex-start;
  gap: 11px;
  margin-top: 12px;
}
.copy {
  flex: 1;
  min-width: 0;
}
.v-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.46;
  overflow-wrap: anywhere;
}
.v-title:hover {
  color: #ff7184;
}
.card-sub {
  color: #a6a7b1;
  margin-top: 5px;
  font-size: 12.5px;
  line-height: 1.5;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}
.creator-link {
  color: #d2d3dc;
  font-weight: 500;
}
.creator-link:hover {
  color: #ff8896;
}
.reason-dot {
  color: #5eead4;
}
.minimal {
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  color: #999ba5;
}

/* Pagination */
.pager-bar {
  margin-top: 32px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.pager-info {
  font-size: 13px;
  color: var(--text-3);
}
.pager-acts {
  display: flex;
  align-items: center;
  gap: 10px;
}

.state {
  display: grid;
  justify-items: center;
  gap: 14px;
  padding: 10vh 0;
  color: #bebfc9;
  text-align: center;
}

@media (hover: hover) {
  .corner[aria-pressed='false'],
  .minimal {
    opacity: 0;
  }
  .v-card:hover button,
  .v-card:focus-within button {
    opacity: 1;
  }
}
@media (min-width: 1520px) {
  .grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1140px) {
  .grid,
  .sk-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .toolbar {
    gap: 12px;
  }
  .filters button {
    padding: 0 13px;
  }
}
@media (max-width: 900px) {
  .discover {
    padding-bottom: 84px;
  }
  .mobile {
    display: block;
  }
  .mob-privacy {
    display: inline-flex;
    width: 34px;
    height: 34px;
    padding: 0;
  }
  .actions .publish {
    display: none;
  }
  .search-shell {
    flex: 1;
    width: auto;
  }
}
@media (max-width: 690px) {
  .discover {
    padding: 0 14px 84px;
  }
  header {
    height: auto;
    flex-wrap: wrap;
    padding: 10px 1px 14px;
    gap: 10px;
  }
  .search-shell {
    order: 3;
    flex-basis: 100%;
  }
  form {
    height: 40px;
  }
  input {
    font-size: 15px;
  }
  .clear-x {
    width: 30px;
    height: 30px;
  }
  kbd {
    display: none;
  }
  .submit {
    height: 30px;
  }
  .actions .btn {
    font-size: 13px;
    height: 34px;
    padding: 0 13px;
  }
  .rail-action {
    display: none;
  }
  .filters {
    overflow-x: auto;
    flex-wrap: nowrap;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  .filters::-webkit-scrollbar {
    display: none;
  }
  .filters button {
    flex: none;
  }
  .minimal {
    width: 32px;
    height: 32px;
  }
  .hero {
    height: 245px;
    border-radius: 15px;
    align-items: end;
  }
  .hero-img {
    width: 100%;
  }
  .hero.hero-portrait .hero-img {
    right: 0;
    left: 0;
    margin: auto;
  }
  .hero:before {
    background: linear-gradient(0deg, #0b0b12f2 10%, #0a091078 72%, #06071144);
  }
  .spot {
    padding: 0 16px 16px;
    max-width: 100%;
  }
  .label {
    font-size: 12px;
    color: #fff;
  }
  h1 {
    font-size: 21px;
    margin: 6px 0;
  }
  .hero-meta {
    font-size: 12px;
  }
  .cta {
    margin-top: 14px;
    gap: 8px;
  }
  .play,
  .hero-save,
  .hero-ch-btn {
    height: 34px;
    font-size: 12.5px;
    padding: 0 12px;
  }
  .hero-ch-btn {
    display: none;
  }
  .paging {
    bottom: 12px;
    right: 12px;
    gap: 2px;
  }
  .slide-count,
  .arr {
    display: none;
  }
  .resume {
    flex-wrap: wrap;
    padding: 10px 12px;
    gap: 6px 8px;
  }
  .resume span {
    flex-basis: 100%;
    order: 3;
  }
  .resume-pos {
    margin-left: auto;
  }
  h2 {
    font-size: 18px;
  }
  .filters {
    order: 3;
    width: 100%;
    gap: 6px;
  }
  .filters button {
    font-size: 13px;
    padding: 0 13px;
    height: 32px;
    line-height: 32px;
  }
  .tool-selects {
    margin-left: 0;
    width: 100%;
  }
  .tool-selects select {
    flex: 1;
    font-size: 12.5px;
  }
  .grid,
  .sk-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
  }
  .frame {
    border-radius: 12px;
  }
  .caption {
    margin-top: 10px;
    gap: 10px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dot:after,
  .v-card,
  .frame {
    transition: none;
  }
  .v-card:hover {
    transform: none;
  }
}
</style>
