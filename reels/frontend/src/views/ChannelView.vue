<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, type ShortVideo } from '../api/client'
import ChannelMark from '../components/ChannelMark.vue'
import CoverImage from '../components/CoverImage.vue'
import ReelIcon from '../components/ReelIcon.vue'
import WatchLater from '../components/WatchLater.vue'
import { notify, reelsSession } from '../stores/session'

const route = useRoute()
const router = useRouter()

const loading = ref(true)
const errorMsg = ref('')
const videos = ref<ShortVideo[]>([])
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const selectedCat = ref('all')
const sortBy = ref<'latest' | 'popular' | 'liked'>('latest')
const subBusy = ref(false)
const visibleCount = ref(16)

const handle = computed(() => {
  const raw = String(route.params.handle || '')
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
})

let fetchSeq = 0

async function loadChannel() {
  const seq = ++fetchSeq
  loading.value = true
  errorMsg.value = ''
  visibleCount.value = 16
  try {
    const res = await reelsApi.listVideos()
    if (seq !== fetchSeq) return
    const target = handle.value.toLowerCase()
    videos.value = (res.items || []).filter(
      (v) => (v.creatorHandle || '').toLowerCase() === target
    )
  } catch (e: any) {
    if (seq !== fetchSeq) return
    errorMsg.value = e.message || '加载创作者频道失败'
    videos.value = []
  } finally {
    if (seq === fetchSeq) loading.value = false
  }
}

const channelMeta = computed(() => {
  const list = videos.value
  if (list.length === 0) return null
  const first = list[0]
  let totalViews = 0
  let totalLikes = 0
  let totalBookmarks = 0
  const catCounts = new Map<string, number>()
  const tagCounts = new Map<string, number>()
  for (const v of list) {
    totalViews += v.viewCount || 0
    totalLikes += v.likeCount || 0
    totalBookmarks += v.bookmarkCount || 0
    catCounts.set(v.category, (catCounts.get(v.category) || 0) + 1)
    for (const t of v.tagList || []) {
      const clean = t.trim()
      if (clean) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1)
    }
  }
  const primaryCategory =
    Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || first.category
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([t]) => t)
  const categories = Array.from(catCounts.keys())

  return {
    name: first.creatorName,
    handle: first.creatorHandle,
    primaryCategory,
    bannerPoster: first.posterUrl,
    subscribed: list.some((v) => v.subscribed),
    sampleVideoId: first.id,
    videoCount: list.length,
    totalViews,
    totalLikes,
    totalBookmarks,
    categories,
    topTags
  }
})

const filteredVideos = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const base = videos.value.filter((v) => {
    if (selectedCat.value !== 'all' && v.category !== selectedCat.value) return false
    if (
      kw &&
      !v.title.toLowerCase().includes(kw) &&
      !(v.description || '').toLowerCase().includes(kw) &&
      !(v.tags || '').toLowerCase().includes(kw)
    ) {
      return false
    }
    return true
  })
  return [...base].sort((a, b) => {
    if (sortBy.value === 'popular') return (b.viewCount || 0) - (a.viewCount || 0) || b.id - a.id
    if (sortBy.value === 'liked') return (b.likeCount || 0) - (a.likeCount || 0) || b.id - a.id
    const ta = a.createdAt ? Date.parse(a.createdAt.replace(' ', 'T')) : a.id
    const tb = b.createdAt ? Date.parse(b.createdAt.replace(' ', 'T')) : b.id
    return tb - ta || b.id - a.id
  })
})

const shownVideos = computed(() => filteredVideos.value.slice(0, visibleCount.value))

function clearSearch() {
  keyword.value = ''
  searchInput.value?.focus()
}

async function toggleSubscribe() {
  const meta = channelMeta.value
  if (!meta) return
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录后订阅创作者', 'info')
    return
  }
  if (subBusy.value) return
  subBusy.value = true
  try {
    const res = await reelsApi.toggleSubscribe(meta.sampleVideoId)
    for (const v of videos.value) {
      v.subscribed = res.subscribed
    }
    notify(res.subscribed ? `已订阅 ${meta.name}` : `已取消订阅 ${meta.name}`, 'success')
  } catch (e: any) {
    notify(e.message || '订阅操作失败', 'error')
  } finally {
    subBusy.value = false
  }
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function formatCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  return String(n || 0)
}

watch(
  () => [reelsSession.loaded, reelsSession.me.id, handle.value],
  ([loaded]) => {
    if (loaded) {
      selectedCat.value = 'all'
      keyword.value = ''
      loadChannel()
    }
  },
  { immediate: true }
)
</script>

<template>
  <main class="channel-page">
    <div class="top-nav">
      <button
        type="button"
        class="btn btn-glass btn-sm"
        @click="router.options.history.state.back ? router.back() : router.push('/')"
      >
        <ReelIcon name="arrow-left" :size="14" />
        <span>返回</span>
      </button>
      <router-link to="/subscriptions" class="btn btn-glass btn-sm">
        <ReelIcon name="bell" :size="14" />
        <span>我的订阅</span>
      </router-link>
    </div>

    <div v-if="loading" class="state-box">正在加载创作者频道…</div>

    <div v-else-if="errorMsg" class="state-box">
      <ReelIcon name="alert" :size="28" />
      <h2>频道加载失败</h2>
      <p>{{ errorMsg }}</p>
      <button type="button" class="btn btn-rose btn-sm" @click="loadChannel">重试</button>
    </div>

    <div v-else-if="!channelMeta" class="state-box">
      <ReelIcon name="user" :size="28" />
      <h2>未找到该创作者公开频道</h2>
      <p>创作者 {{ handle }} 暂无公开视频，或作品已下架。</p>
      <router-link to="/" class="btn btn-rose btn-sm">返回发现首页</router-link>
    </div>

    <template v-else>
      <!-- Channel Banner & Profile Header -->
      <section class="channel-hero">
        <img :src="channelMeta.bannerPoster" alt="" aria-hidden="true" class="hero-backdrop" />
        <div class="hero-scrim"></div>
        <div class="hero-content">
          <div class="profile-left">
            <ChannelMark
              :name="channelMeta.name"
              :category="channelMeta.primaryCategory"
              class="hero-avatar"
            />
            <div class="profile-copy">
              <div class="profile-title-row">
                <h1>{{ channelMeta.name }}</h1>
                <span class="cat-badge">
                  {{ CAT_LABELS[channelMeta.primaryCategory] || channelMeta.primaryCategory }}
                </span>
              </div>
              <p class="handle-line">{{ channelMeta.handle }}</p>
              <div class="stats-row">
                <span><strong>{{ channelMeta.videoCount }}</strong> 支公开视频</span>
                <span>·</span>
                <span><strong>{{ formatCount(channelMeta.totalViews) }}</strong> 次累计播放</span>
                <span>·</span>
                <span><strong>{{ formatCount(channelMeta.totalLikes) }}</strong> 次点赞</span>
                <span>·</span>
                <span><strong>{{ formatCount(channelMeta.totalBookmarks) }}</strong> 次收藏</span>
              </div>
              <div v-if="channelMeta.topTags.length" class="tag-strip">
                <span v-for="t in channelMeta.topTags" :key="t" class="tag-chip"># {{ t }}</span>
              </div>
            </div>
          </div>

          <div class="profile-actions">
            <button
              type="button"
              :class="['btn', channelMeta.subscribed ? 'btn-glass' : 'btn-rose']"
              :disabled="subBusy"
              @click="toggleSubscribe"
            >
              <ReelIcon :name="channelMeta.subscribed ? 'check' : 'bell'" :size="15" />
              <span>{{ channelMeta.subscribed ? '已订阅频道' : '订阅创作者' }}</span>
            </button>
            <router-link
              v-if="filteredVideos.length > 0"
              :to="`/watch/${filteredVideos[0].id}`"
              class="btn btn-glass"
            >
              <ReelIcon name="play" :size="15" />
              <span>播放最新作品</span>
            </router-link>
          </div>
        </div>
      </section>

      <!-- Channel Filter & Search Toolbar -->
      <section class="channel-toolbar">
        <div class="tool-left">
          <h2>频道视频 <small>{{ filteredVideos.length }}</small></h2>
          <div v-if="channelMeta.categories.length > 1" class="cat-pills">
            <button
              type="button"
              :class="['pill', { active: selectedCat === 'all' }]"
              @click="selectedCat = 'all'"
            >
              全部
            </button>
            <button
              v-for="cat in channelMeta.categories"
              :key="cat"
              type="button"
              :class="['pill', { active: selectedCat === cat }]"
              @click="selectedCat = cat"
            >
              {{ CAT_LABELS[cat] || cat }}
            </button>
          </div>
        </div>

        <div class="tool-right">
          <div class="ch-search">
            <ReelIcon name="search" :size="14" />
            <input
              ref="searchInput"
              v-model="keyword"
              type="search"
              placeholder="搜索频道内作品…"
              aria-label="搜索频道内作品"
              @keydown.esc="clearSearch"
            />
            <button
              v-if="keyword"
              type="button"
              class="clear-btn"
              aria-label="清空搜索"
              @click="clearSearch"
            >
              <ReelIcon name="close" :size="12" />
            </button>
          </div>

          <select v-model="sortBy" aria-label="排序方式" class="sort-select">
            <option value="latest">最新发布</option>
            <option value="popular">最多播放</option>
            <option value="liked">最多点赞</option>
          </select>
        </div>
      </section>

      <div v-if="filteredVideos.length === 0" class="state-box">
        <ReelIcon name="search" :size="26" />
        <h3>没有符合筛选条件的频道作品</h3>
        <button type="button" class="btn btn-glass btn-sm" @click="keyword = ''; selectedCat = 'all'">
          查看该创作者全部作品
        </button>
      </div>

      <template v-else>
        <section class="ch-grid">
          <article v-for="v in shownVideos" :key="v.id" class="v-card">
            <div class="frame">
              <router-link :to="`/watch/${v.id}`" :aria-label="`播放 ${v.title}`" class="frame-link">
                <CoverImage :src="v.posterUrl" :alt="v.title" />
                <span class="stamp">{{ formatDuration(v.durationSec) }}</span>
                <span class="cat-float">{{ CAT_LABELS[v.category] || v.category }}</span>
                <i
                  v-if="v.lastPositionSec > 0"
                  class="prog-line"
                  :style="{ width: Math.min(100, (v.lastPositionSec * 100) / Math.max(1, v.durationSec)) + '%' }"
                ></i>
              </router-link>
              <WatchLater :video="v" class="corner" />
            </div>

            <div class="card-body">
              <router-link :to="`/watch/${v.id}`" class="v-title" :title="v.title">
                {{ v.title }}
              </router-link>
              <p class="card-meta">
                <span>{{ formatCount(v.viewCount) }} 次观看</span>
                <span>·</span>
                <span>{{ formatCount(v.likeCount) }} 赞</span>
                <span v-if="v.createdAt">· {{ v.createdAt.slice(0, 10) }}</span>
              </p>
            </div>
          </article>
        </section>

        <div v-if="filteredVideos.length > shownVideos.length" class="load-more-bar">
          <span class="load-hint">已展示 {{ shownVideos.length }} / {{ filteredVideos.length }} 支作品</span>
          <button type="button" class="btn btn-glass" @click="visibleCount += 16">
            加载更多
          </button>
        </div>
      </template>
    </template>
  </main>
</template>

<style scoped>
.channel-page {
  max-width: 1480px;
  margin: 0 auto;
  padding: 18px clamp(16px, 2.5vw, 36px) 56px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.top-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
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
.state-box h2,
.state-box h3 {
  color: #fff;
}
.state-box p {
  font-size: 13.5px;
  color: var(--text-3);
  max-width: 420px;
}

.channel-hero {
  position: relative;
  border-radius: 20px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: #14151b;
  min-height: 204px;
  display: flex;
  align-items: flex-end;
}
.hero-backdrop {
  position: absolute;
  inset: -12%;
  width: 124%;
  height: 124%;
  max-width: none;
  object-fit: cover;
  filter: blur(28px) brightness(0.42) saturate(1.2);
  pointer-events: none;
}
.hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(14, 15, 18, 0.25) 0%, rgba(14, 15, 18, 0.92) 100%);
}
.hero-content {
  position: relative;
  z-index: 1;
  width: 100%;
  padding: 26px 28px;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 20px;
  flex-wrap: wrap;
}
.profile-left {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
  flex: 1;
}
.hero-avatar {
  width: 72px;
  height: 72px;
  font-size: 28px;
}
.profile-copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.profile-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.profile-title-row h1 {
  font-size: clamp(22px, 2.4vw, 30px);
  font-weight: 800;
  line-height: 1.2;
}
.cat-badge {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  font-size: 12px;
  font-weight: 600;
  color: #f1f5f9;
}
.handle-line {
  font-size: 13.5px;
  color: var(--text-2);
}
.stats-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--text-2);
}
.stats-row strong {
  color: #fff;
  font-weight: 700;
}
.tag-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.tag-chip {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  font-size: 11.5px;
  color: #d4d4d8;
}
.profile-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.channel-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.tool-left,
.tool-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.tool-left h2 {
  font-size: 19px;
  font-weight: 700;
}
.tool-left small {
  margin-left: 6px;
  font-size: 14px;
  color: var(--text-3);
  font-weight: 500;
}
.cat-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.pill {
  height: 32px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #1c1d23;
  color: var(--text-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.pill.active {
  background: #fff;
  color: #101116;
  border-color: #fff;
}

.ch-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px 0 12px;
  border-radius: 999px;
  background: #1b1c22;
  border: 1px solid var(--border);
  color: var(--text-3);
  width: 240px;
}
.ch-search:focus-within {
  border-color: var(--rose);
}
.ch-search input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 13px;
  outline: none;
}
.ch-search input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.clear-btn {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.14);
  color: var(--text-2);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.sort-select {
  height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #1b1c22;
  color: #e4e4e7;
  font-size: 13px;
  cursor: pointer;
}

.ch-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 24px 18px;
}
.frame {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 13px;
  overflow: hidden;
  background: #191a21;
}
.frame-link {
  display: block;
  width: 100%;
  height: 100%;
}
.v-card:hover :deep(.cover-fg) {
  transform: scale(1.04);
}
.stamp {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 2;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.84);
  color: #fff;
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.cat-float {
  position: absolute;
  left: 8px;
  top: 8px;
  z-index: 2;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(8, 9, 12, 0.72);
  color: #e4e4e7;
  font-size: 11px;
  font-weight: 600;
}
.prog-line {
  position: absolute;
  left: 0;
  bottom: 0;
  z-index: 2;
  height: 3px;
  background: var(--rose);
}
.corner {
  position: absolute;
  right: 8px;
  top: 8px;
  z-index: 3;
}
.card-body {
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.v-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.44;
  overflow-wrap: anywhere;
}
.v-title:hover {
  color: #ff778a;
}
.card-meta {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--text-2);
}

.load-more-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding-top: 10px;
}
.load-hint {
  font-size: 12.5px;
  color: var(--text-3);
}

@media (max-width: 1280px) {
  .ch-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 900px) {
  .ch-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hero-content {
    padding: 18px 16px;
  }
  .hero-avatar {
    width: 56px;
    height: 56px;
    font-size: 22px;
  }
}
@media (max-width: 580px) {
  .ch-grid {
    grid-template-columns: 1fr;
  }
  .ch-search {
    width: 100%;
  }
  .tool-right {
    width: 100%;
  }
}
</style>
