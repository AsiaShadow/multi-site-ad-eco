<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { CAT_LABELS, reelsApi, type ShortVideo } from '../api/client'
import ChannelMark from '../components/ChannelMark.vue'
import CoverImage from '../components/CoverImage.vue'
import ReelIcon from '../components/ReelIcon.vue'
import WatchLater from '../components/WatchLater.vue'
import { notify, reelsSession } from '../stores/session'

import { refreshInbox,unread,marking,unavailable } from '../stores/inbox'
const onlyNew=ref(false)
const PAGE_SIZE = 16

const loading = ref(true)
const errorMsg = ref('')
const allVideos = ref<ShortVideo[]>([])
const activeCreator = ref('ALL')
const visibleCount = ref(PAGE_SIZE)
const busyHandle = ref('')

interface CreatorSummary {
  name: string
  handle: string
  category: string
  count: number
  totalViews: number
  sampleVideoId: number
  subscribed: boolean
}

const allSubscribed = computed(() => allVideos.value.filter((v) => v.subscribed === true))

const creators = computed<CreatorSummary[]>(() => {
  const map = new Map<string, CreatorSummary>()
  for (const v of allSubscribed.value) {
    const existing = map.get(v.creatorHandle)
    if (existing) {
      existing.count += 1
      existing.totalViews += v.viewCount || 0
    } else {
      map.set(v.creatorHandle, {
        name: v.creatorName,
        handle: v.creatorHandle,
        category: v.category,
        count: 1,
        totalViews: v.viewCount || 0,
        sampleVideoId: v.id,
        subscribed: true
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || b.totalViews - a.totalViews)
})

const recommendedCreators = computed<CreatorSummary[]>(() => {
  const subscribedHandles = new Set(creators.value.map((c) => c.handle))
  const map = new Map<string, CreatorSummary>()
  for (const v of allVideos.value) {
    if (!v.creatorHandle || subscribedHandles.has(v.creatorHandle)) continue
    const existing = map.get(v.creatorHandle)
    if (existing) {
      existing.count += 1
      existing.totalViews += v.viewCount || 0
    } else {
      map.set(v.creatorHandle, {
        name: v.creatorName,
        handle: v.creatorHandle,
        category: v.category,
        count: 1,
        totalViews: v.viewCount || 0,
        sampleVideoId: v.id,
        subscribed: false
      })
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.totalViews - a.totalViews || b.count - a.count)
    .slice(0, 8)
})

const filteredVideos = computed(() => {
  const base =
    activeCreator.value === 'ALL'
      ? allSubscribed.value
      : allSubscribed.value.filter((v) => v.creatorHandle === activeCreator.value)
  return base.filter(v=>!onlyNew.value||unread.value.has(v.id)).sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt.replace(' ', 'T')) : a.id
    const tb = b.createdAt ? Date.parse(b.createdAt.replace(' ', 'T')) : b.id
    return tb - ta || b.id - a.id
  })
})

const unreadIds=computed(()=>allSubscribed.value.filter(v=>unread.value.has(v.id)).map(v=>v.id))
let requestId=0
const shownVideos = computed(() => filteredVideos.value.slice(0, visibleCount.value))

function channelPath(handle: string): string {
  return `/channel/${encodeURIComponent(handle)}`
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function formatViews(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  return String(n || 0)
}

async function loadSubscriptions() {
  const token=++requestId
  const owner=reelsSession.me.id
  allVideos.value=[]
  if (reelsSession.me.id <= 0) {
    allVideos.value = []
    loading.value = false
    return
  }
  loading.value = true
  errorMsg.value = ''
  visibleCount.value = PAGE_SIZE
  try {
    const [res]=await Promise.all([reelsApi.listVideos(),refreshInbox()])
    if(token!==requestId||owner!==reelsSession.me.id)return
    allVideos.value = Array.isArray(res.items) ? res.items : []
    if (
      activeCreator.value !== 'ALL' &&
      !allVideos.value.some((v) => v.subscribed && v.creatorHandle === activeCreator.value)
    ) {
      activeCreator.value = 'ALL'
    }
  } catch (e: any) {
    if(token===requestId)errorMsg.value = e.message || '加载订阅列表失败'
  } finally {
    if(token===requestId)loading.value = false
  }
}

async function toggleCreatorSubscription(videoId: number, creatorName: string, handle: string) {
  if (busyHandle.value === handle) return
  busyHandle.value = handle
  try {
    const res = await reelsApi.toggleSubscribe(videoId)
    for (const v of allVideos.value) {
      if (v.creatorHandle === handle) v.subscribed = res.subscribed
    }
    if (!res.subscribed && activeCreator.value === handle) {
      activeCreator.value = 'ALL'
    }
    notify(res.subscribed ? `已订阅 ${creatorName}` : `已取消订阅 ${creatorName}`, 'success')
  } catch (e: any) {
    notify(e.message || '订阅操作失败', 'error')
  } finally {
    busyHandle.value = ''
  }
}

onMounted(() => {
  if (reelsSession.loaded) loadSubscriptions()
})

watch(
  () => [reelsSession.loaded, reelsSession.me.id],
  ([loaded]) => {
    if (loaded) loadSubscriptions()
  }
)
</script>

<template>
  <div class="sub-page">
    <header class="page-head">
      <div>
        <h1>订阅动态</h1>
        <p>按时间浏览订阅作品。未读标记包含订阅前发布的作品，独立于观看历史。</p>
      </div>
      <router-link to="/" class="btn btn-glass btn-sm">
        <ReelIcon name="home" :size="14" />
        <span>去发现更多内容</span>
      </router-link>
    </header>

    <!-- Guest Guard -->
    <div v-if="reelsSession.loaded && reelsSession.me.id <= 0" class="state-box">
      <ReelIcon name="lock" :size="28" />
      <h2>登录后查看订阅更新</h2>
      <p>登录后即可订阅喜爱的创作者频道，并在这里按发布时间集中追更。</p>
      <button type="button" class="btn btn-rose" @click="reelsSession.authOpen = true">立即登录 / 注册</button>
    </div>

    <div v-else-if="loading" class="state-box">正在加载订阅动态…</div>

    <div v-else-if="errorMsg" class="state-box">
      <ReelIcon name="alert" :size="28" />
      <h2>加载失败</h2>
      <p>{{ errorMsg }}</p>
      <button type="button" class="btn btn-rose" @click="loadSubscriptions">重试</button>
    </div>

    <template v-else>
      <div v-if="allSubscribed.length === 0" class="state-box">
        <ReelIcon name="bell" :size="28" />
        <h2>暂未订阅任何创作者</h2>
        <p>可以从下方真实创作者中一键关注，或在视频详情页点击「订阅创作者」。</p>
        <div class="state-acts">
          <router-link to="/" class="btn btn-rose">浏览发现首页</router-link>
          <router-link to="/shorts" class="btn btn-glass">进入沉浸短视频</router-link>
        </div>
      </div>

      <template v-else>
        <div class="updates-bar">
          <div class="read-modes">
            <button :aria-pressed="!onlyNew" @click="onlyNew=false;visibleCount=PAGE_SIZE">全部 · {{allSubscribed.length}}</button>
            <button :aria-pressed="onlyNew" :disabled="unavailable" @click="onlyNew=true;visibleCount=PAGE_SIZE">未读 · {{unreadIds.length}}</button>
          </div>
          <button v-if="unavailable" class="btn btn-glass" @click="loadSubscriptions">同步失败，重试</button>
          <button v-else-if="unreadIds.length" class="btn btn-glass btn-sm" :disabled="marking" @click="refreshInbox(unreadIds.slice(0,500))">{{unreadIds.length>500?'前 500 条标为已读':'全部标为已读'}}</button>
          <button v-else class="btn btn-glass btn-sm" @click="loadSubscriptions">刷新动态</button>
        </div>
        <!-- Subscribed Creators Strip -->
        <section class="creator-strip" aria-label="已订阅创作者筛选">
          <button
            type="button"
            :class="['cr-chip', { active: activeCreator === 'ALL' }]"
            @click="activeCreator = 'ALL'; visibleCount = PAGE_SIZE"
          >
            <span>全部订阅 ({{ creators.length }})</span>
          </button>

          <div
            v-for="c in creators"
            :key="c.handle"
            :class="['cr-chip', { active: activeCreator === c.handle }]"
          >
            <button
              type="button"
              class="cr-select"
              @click="activeCreator = c.handle; visibleCount = PAGE_SIZE"
            >
              <ChannelMark :name="c.name" :category="c.category" />
              <span>{{ c.name }}</span>
              <small>{{ c.count }}</small>
            </button>
            <router-link
              :to="channelPath(c.handle)"
              class="cr-enter"
              :title="`进入 ${c.name} 频道`"
              :aria-label="`进入 ${c.name} 频道`"
            >
              <ReelIcon name="arrow-right" :size="12" />
            </router-link>
            <button
              type="button"
              class="cr-unsub"
              title="取消订阅"
              aria-label="取消订阅"
              :disabled="busyHandle === c.handle"
              @click="toggleCreatorSubscription(c.sampleVideoId, c.name, c.handle)"
            >
              <ReelIcon name="close" :size="12" />
            </button>
          </div>
        </section>

        <!-- Subscribed Video Grid -->
        <div v-if="onlyNew&&!filteredVideos.length" class="inbox-empty">
          <ReelIcon name="bell" :size="26"/><strong>{{unavailable?'未读状态同步失败':'当前没有未读作品'}}</strong>
          <button class="btn btn-glass btn-sm" @click="onlyNew=false">查看全部作品</button>
        </div>
        <section class="sub-grid">
          <article v-for="v in shownVideos" :key="v.id" class="sub-card">
            <div class="sc-thumb-wrap">
              <router-link :to="`/watch/${v.id}`" class="sc-thumb">
                <CoverImage :src="v.posterUrl" :alt="v.title" />
                <span class="sc-cat" v-if="!v.posterUrl?.includes('/motion-')">{{ CAT_LABELS[v.category] || v.category }}</span>
                <span class="sc-dur">{{ formatDuration(v.durationSec) }}</span>
              </router-link>
              <WatchLater :video="v" class="sc-later" />
            </div>

            <div class="sc-body">
              <router-link :to="`/watch/${v.id}`" class="sc-title">{{ v.title }}</router-link>
              <div class="sc-creator">
                <router-link :to="channelPath(v.creatorHandle)" class="sc-creator-link">
                  <ChannelMark :name="v.creatorName" :category="v.category" />
                  <span>{{ v.creatorName }}</span>
                </router-link>
                <button
                  type="button"
                  class="unsub-link"
                  :disabled="busyHandle === v.creatorHandle"
                  @click="toggleCreatorSubscription(v.id, v.creatorName, v.creatorHandle)"
                >
                  取消订阅
                </button>
              </div>
              <button v-if="unread.has(v.id)" class="mark-read" :disabled="marking" @click="refreshInbox([v.id])"><i/>未读 · 标为已读</button>
              <div class="sc-meta">
                <span>{{ formatViews(v.viewCount) }} 次播放</span>
                <span>·</span>
                <span>{{ formatViews(v.likeCount) }} 赞</span>
                <span v-if="v.createdAt">· {{ v.createdAt.slice(0, 10) }}</span>
              </div>
            </div>
          </article>
        </section>

        <div v-if="filteredVideos.length > shownVideos.length" class="load-more">
          <span class="load-hint">已展示 {{ shownVideos.length }} / {{ filteredVideos.length }} 支订阅视频</span>
          <button type="button" class="btn btn-glass" @click="visibleCount += PAGE_SIZE">
            加载更多
          </button>
        </div>
      </template>

      <!-- Real Creator Discovery Directory -->
      <section v-if="recommendedCreators.length > 0" class="discover-creators">
        <div class="dc-head">
          <h2>发现更多创作者</h2>
          <span>基于当前平台公开作品聚合</span>
        </div>
        <div class="dc-grid">
          <div v-for="c in recommendedCreators" :key="c.handle" class="dc-card">
            <router-link :to="channelPath(c.handle)" class="dc-info">
              <ChannelMark :name="c.name" :category="c.category" class="dc-av" />
              <div class="dc-copy">
                <strong>{{ c.name }}</strong>
                <span class="dc-handle">{{ c.handle }}</span>
                <small>{{ c.count }} 支作品 · {{ formatViews(c.totalViews) }} 次播放</small>
              </div>
            </router-link>
            <div class="dc-acts">
              <button
                type="button"
                class="btn btn-rose btn-sm"
                :disabled="busyHandle === c.handle"
                @click="toggleCreatorSubscription(c.sampleVideoId, c.name, c.handle)"
              >
                <ReelIcon name="bell" :size="13" />
                <span>订阅</span>
              </button>
              <router-link :to="channelPath(c.handle)" class="btn btn-glass btn-sm">
                频道
              </router-link>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.sub-page {
  max-width: 1420px;
  margin: 0 auto;
  padding: 24px 28px 56px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.page-head h1 {
  font-size: 24px;
  font-weight: 800;
}
.page-head p {
  font-size: 13.5px;
  color: var(--text-3);
  margin-top: 4px;
}

.state-box {
  padding: 56px 20px;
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
.state-box h2 {
  font-size: 18px;
  color: #fff;
}
.state-box p {
  font-size: 13.5px;
  color: var(--text-3);
  max-width: 420px;
}
.state-acts {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}

.creator-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.cr-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.cr-chip.active {
  background: #fff;
  color: #08090c;
  border-color: #fff;
}
.cr-select {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.cr-select .monogram {
  font-size: 12px;
  width: 22px;
  height: 22px;
}
.cr-select small {
  opacity: 0.7;
  font-size: 11.5px;
}
.cr-enter,
.cr-unsub {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(128, 128, 128, 0.2);
  color: inherit;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.cr-enter:hover {
  background: var(--rose);
  color: #fff;
}

.sub-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}
.sub-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.sc-thumb-wrap {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #000;
}
.sc-thumb {
  display: block;
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
}
.sc-later {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 3;
}
.sc-cat {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(8, 9, 12, 0.78);
  font-size: 11px;
  font-weight: 600;
}
.sc-dur {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 2;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.85);
  font-size: 11px;
  font-weight: 700;
}

.sc-body {
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sc-title {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.4;
  color: #fff;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.sc-title:hover {
  color: #fda4af;
}
.sc-creator {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-2);
}
.sc-creator-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.sc-creator-link:hover {
  color: #fff;
}
.sc-creator-link .monogram {
  font-size: 12px;
  width: 22px;
  height: 22px;
}
.unsub-link {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 11.5px;
  cursor: pointer;
}
.unsub-link:hover {
  color: var(--rose);
}
.sc-meta {
  font-size: 11.5px;
  color: var(--text-3);
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.load-more {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.load-hint {
  font-size: 12.5px;
  color: var(--text-3);
}

/* Discover More Creators */
.discover-creators {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}
.dc-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dc-head h2 {
  font-size: 18px;
  font-weight: 700;
}
.dc-head span {
  font-size: 12.5px;
  color: var(--text-3);
}
.dc-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.dc-card {
  padding: 14px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dc-info {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}
.dc-av {
  width: 42px;
  height: 42px;
  font-size: 16px;
}
.dc-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dc-copy strong {
  font-size: 14px;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dc-handle {
  font-size: 12px;
  color: var(--text-3);
}
.dc-copy small {
  font-size: 11.5px;
  color: var(--text-2);
}
.dc-acts {
  display: flex;
  gap: 8px;
}
.dc-acts .btn {
  flex: 1;
}

@media (max-width: 1200px) {
  .dc-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 1024px) {
  .sub-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 900px) {
  .sub-page {
    padding: 16px 14px 28px;
  }
}
@media (max-width: 580px) {
  .sub-grid,
  .dc-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<style scoped>
.updates-bar,.read-modes,.mark-read{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.updates-bar{justify-content:space-between;margin:4px 0 16px}
.read-modes{background:#1a1b21;padding:4px;border-radius:12px}
.read-modes button,.mark-read{border:0;background:transparent;cursor:pointer;color:#c6c8d2;font-size:13px;padding:8px 12px;border-radius:9px}
.read-modes [aria-pressed=true]{background:#fff;color:#14141a;font-weight:700}
.mark-read{color:#ff8596;padding:4px 0;width:max-content}.mark-read i{width:6px;height:6px;background:currentColor;border-radius:50%}
.mark-read:hover{color:#fff}.inbox-empty{display:grid;justify-items:center;gap:12px;padding:44px 0;color:#ddd}
@media(max-width:460px){.read-modes button{padding:7px}.updates-bar .btn{font-size:12px;padding:8px}}
</style>