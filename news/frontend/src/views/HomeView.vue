<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CHANNEL_LABELS, newsApi, type Article } from '../api/client'
import AdSlotCard from '../components/AdSlotCard.vue'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, startLink, unlink } from '../stores/session'

const route = useRoute()
const router = useRouter()
const channel = ref('all')
const keyword = ref('')
const articles = ref<Article[]>([])
const featured = ref<Article[]>([])
const hot = ref<Article[]>([])
const loading = ref(true)
const errorMsg = ref('')

const channels = [
  { key: 'all', label: '头条推荐' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学科技' },
  { key: 'camera', label: '影像视觉' },
  { key: 'outdoor', label: '山野户外' }
]

const showBento = computed(() => channel.value === 'all' && !keyword.value && featured.value.length > 0)
const leadStory = computed(() => featured.value[0] || articles.value[0] || null)
const sideStories = computed(() => featured.value.slice(1, 4))
const feedArticles = computed(() => {
  if (!showBento.value) return articles.value
  const shownIds = new Set([leadStory.value?.id, ...sideStories.value.map((s) => s.id)].filter(Boolean))
  const rest = articles.value.filter((a) => !shownIds.has(a.id))
  return rest.length >= 2 ? rest : articles.value
})

async function load() {
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await newsApi.listArticles({ channel: channel.value, q: keyword.value })
    articles.value = res.items
    featured.value = res.featured
    hot.value = res.hot
  } catch (e: any) {
    errorMsg.value = e.message || '加载报道失败'
  } finally {
    loading.value = false
  }
}

function pickChannel(key: string) {
  channel.value = key
  load()
}

function clearSearch() {
  channel.value = 'all'
  keyword.value = ''
  router.replace({ path: '/' })
  load()
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/news/images/news-sports.jpg'
  }
}

watch(
  () => route.query.q,
  (q) => {
    keyword.value = typeof q === 'string' ? q : ''
    load()
  },
  { immediate: true }
)
</script>

<template>
  <div class="container news-home">
    <!-- Editorial Channel Underline Bar -->
    <nav class="ch-bar" aria-label="新闻频道">
      <button
        v-for="c in channels"
        :key="c.key"
        :class="['ch-tab', { active: channel === c.key }]"
        @click="pickChannel(c.key)"
      >
        {{ c.label }}
      </button>
    </nav>

    <!-- Editorial Bento Lead -->
    <section v-if="showBento && leadStory" class="bento-lead">
      <router-link :to="`/article/${leadStory.id}`" class="lead-main card">
        <img :src="leadStory.coverImage" :alt="leadStory.title" class="lead-img" @error="onImgError" />
        <div class="lead-overlay">
          <span :class="['ch-badge', `ch-${leadStory.channel}`]">
            {{ CHANNEL_LABELS[leadStory.channel] }} · 封面深度
          </span>
          <h1>{{ leadStory.title }}</h1>
          <p>{{ leadStory.summary }}</p>
          <div class="lead-meta">
            <span>{{ leadStory.author }}</span>
            <span>·</span>
            <span>{{ leadStory.sourceName }}</span>
            <span>·</span>
            <span class="meta-inline"><NewsIcon name="clock" :size="12" /> {{ leadStory.readMinutes }} 分钟</span>
          </div>
        </div>
      </router-link>

      <div class="lead-side">
        <router-link
          v-for="s in sideStories"
          :key="s.id"
          :to="`/article/${s.id}`"
          class="side-story card"
        >
          <img :src="s.coverImage" :alt="s.title" class="side-thumb" @error="onImgError" />
          <div class="side-text">
            <span :class="['ch-badge', `ch-${s.channel}`]">{{ CHANNEL_LABELS[s.channel] }}</span>
            <h3>{{ s.title }}</h3>
            <span class="mini-meta">{{ s.sourceName }} · {{ s.viewCount.toLocaleString() }} 阅读</span>
          </div>
        </router-link>
      </div>
    </section>

    <!-- Main Feed + Sidebar -->
    <section class="content-layout">
      <div class="feed-col">
        <div class="sec-head">
          <h2>{{ keyword ? `检索“${keyword}”的结果` : showBento ? '最新报道' : CHANNEL_LABELS[channel] }}</h2>
          <span class="count">共 {{ feedArticles.length }} 篇</span>
        </div>

        <div v-if="loading" class="card empty">正在加载最新报道…</div>
        <div v-else-if="errorMsg" class="card empty">
          <span class="empty-ico"><NewsIcon name="alert" :size="24" /></span>
          <p>{{ errorMsg }}</p>
          <button class="btn btn-primary btn-sm" @click="load">
            <NewsIcon name="refresh" :size="13" /> 重新加载
          </button>
        </div>
        <div v-else-if="feedArticles.length === 0" class="card empty">
          <span class="empty-ico"><NewsIcon name="search" :size="24" /></span>
          <p>未找到匹配的报道文章</p>
          <button class="btn btn-outline btn-sm" @click="clearSearch">查看全部头条</button>
        </div>

        <div v-else class="article-list">
          <template v-for="(item, idx) in feedArticles" :key="item.id">
            <router-link :to="`/article/${item.id}`" class="feed-card card">
              <div class="feed-text">
                <div class="feed-meta-top">
                  <span :class="['ch-badge', `ch-${item.channel}`]">{{ CHANNEL_LABELS[item.channel] }}</span>
                  <span class="src">{{ item.sourceName }}</span>
                  <span class="dot">·</span>
                  <span class="meta-inline"><NewsIcon name="clock" :size="12" /> {{ item.readMinutes }} 分钟</span>
                </div>
                <h3 class="feed-title">{{ item.title }}</h3>
                <p class="feed-summary">{{ item.summary }}</p>
                <div class="feed-meta-bot">
                  <span>作者 {{ item.author }}</span>
                  <span class="stats-inline">
                    <span class="meta-inline"><NewsIcon name="eye" :size="12" /> {{ item.viewCount.toLocaleString() }}</span>
                    <span class="meta-inline"><NewsIcon name="heart" :size="12" /> {{ item.likeCount }}</span>
                  </span>
                </div>
              </div>
              <div class="feed-img-wrap">
                <img :src="item.coverImage" :alt="item.title" loading="lazy" @error="onImgError" />
              </div>
            </router-link>

            <!-- 原生信息流推广位 NEWS_FEED（无合格广告则自动折叠不留白框） -->
            <AdSlotCard
              v-if="idx === Math.min(1, feedArticles.length - 1)"
              slot-name="NEWS_FEED"
              :refresh-key="`${channel}-${keyword}`"
            />
          </template>
        </div>
      </div>

      <!-- Sticky Editorial Sidebar -->
      <aside class="sidebar">
        <div class="card pref-card">
          <div class="pref-head">
            <span class="pulse-dot" :class="{ linked: newsSession.me.linked }"></span>
            <strong>{{ newsSession.me.linked ? '个性化推荐已开启' : '个性化推荐设置' }}</strong>
          </div>
          <p v-if="newsSession.me.linked">
            你已授权内容偏好关联，阅读流中的品牌推荐将结合你的关注领域展示，可随时撤回。
          </p>
          <p v-else>
            授权后可获得更贴合日常关注品类的内容推荐，未开启时仅展示精选通投内容。
          </p>
          <div class="pref-btns">
            <button v-if="!newsSession.me.linked" class="btn btn-crimson btn-sm" @click="startLink">
              <NewsIcon name="sparkles" :size="13" /> 关联个性化推荐
            </button>
            <button v-else class="btn btn-outline btn-sm" @click="unlink">
              撤回授权
            </button>
            <a href="/mall/" class="btn btn-outline btn-sm">
              <span>逛星选商城</span>
              <NewsIcon name="arrow-right" :size="12" />
            </a>
          </div>
        </div>

        <div class="card hot-card">
          <h3>24 小时热读榜</h3>
          <ol class="hot-list">
            <li v-for="(h, idx) in hot" :key="h.id">
              <router-link :to="`/article/${h.id}`" class="hot-item">
                <span :class="['rank', { top: idx < 3 }]">{{ idx + 1 }}</span>
                <div class="hot-info">
                  <div class="hot-title">{{ h.title }}</div>
                  <span class="hot-views">{{ h.viewCount.toLocaleString() }} 阅读</span>
                </div>
              </router-link>
            </li>
          </ol>
        </div>
      </aside>
    </section>
  </div>
</template>

<style scoped>
.news-home { padding-top: 10px; }
.ch-bar {
  display: flex;
  gap: 24px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 20px;
  overflow-x: auto;
  white-space: nowrap;
  scrollbar-width: none;
}
.ch-bar::-webkit-scrollbar { display: none; }
.ch-tab {
  position: relative;
  border: none;
  background: transparent;
  padding: 11px 2px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
  flex-shrink: 0;
  transition: color 0.15s;
}
.ch-tab:hover { color: var(--ink); }
.ch-tab.active { color: var(--crimson); font-weight: 800; }
.ch-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2.5px;
  background: var(--crimson);
}

.bento-lead {
  display: grid;
  grid-template-columns: 1.35fr 0.95fr;
  gap: 18px;
  margin-bottom: 28px;
}
.lead-main {
  position: relative;
  min-height: 360px;
  overflow: hidden;
  border: none;
}
.lead-img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.5s ease; }
.lead-main:hover .lead-img { transform: scale(1.03); }
.lead-overlay {
  position: absolute;
  inset: auto 0 0 0;
  padding: 28px 24px 22px;
  background: linear-gradient(transparent, rgba(20, 20, 22, 0.9) 48%);
  color: #fff;
}
.lead-overlay h1 {
  font-family: var(--serif);
  font-size: clamp(20px, 2.2vw, 28px);
  line-height: 1.3;
  margin: 10px 0 8px;
}
.lead-overlay p {
  font-size: 13px;
  color: #e4e4e7;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.lead-meta { margin-top: 10px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: #d4d4d8; }
.meta-inline { display: inline-flex; align-items: center; gap: 4px; }

.lead-side { display: flex; flex-direction: column; gap: 12px; }
.side-story {
  flex: 1;
  display: grid;
  grid-template-columns: 124px 1fr;
  gap: 12px;
  padding: 12px;
  align-items: center;
  transition: transform 0.16s, border-color 0.16s;
}
.side-story:hover { transform: translateX(3px); border-color: var(--border-strong); }
.side-thumb { width: 124px; height: 86px; border-radius: 8px; object-fit: cover; }
.side-text { min-width: 0; }
.side-text h3 {
  font-family: var(--serif);
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.4;
  margin: 5px 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.mini-meta { font-size: 11.5px; color: var(--ink-3); }

.content-layout { display: grid; grid-template-columns: 1fr 330px; gap: 24px; align-items: start; }
.sec-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 14px;
  padding-bottom: 9px;
  border-bottom: 2px solid var(--ink);
}
.sec-head h2 { font-family: var(--serif); font-size: 20px; font-weight: 800; }
.count { font-size: 12px; color: var(--ink-3); }

.article-list { display: flex; flex-direction: column; gap: 14px; }
.feed-card {
  display: grid;
  grid-template-columns: 1fr 200px;
  gap: 18px;
  padding: 18px;
  transition: box-shadow 0.18s, transform 0.18s, border-color 0.18s;
}
.feed-card:hover { box-shadow: var(--shadow-md); transform: translateY(-2px); border-color: var(--border-strong); }
.feed-text { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.feed-meta-top { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; font-size: 12px; color: var(--ink-3); }
.src { font-weight: 600; color: var(--ink-2); }
.feed-title { font-family: var(--serif); font-size: 19px; font-weight: 800; line-height: 1.36; }
.feed-summary {
  font-size: 13.5px;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.feed-meta-bot {
  margin-top: auto;
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 12px;
  color: var(--ink-3);
}
.stats-inline { display: inline-flex; gap: 12px; }
.feed-img-wrap { aspect-ratio: 4 / 3; border-radius: 8px; overflow: hidden; background: var(--surface-soft); }
.feed-img-wrap img { width: 100%; height: 100%; object-fit: cover; }

.sidebar { position: sticky; top: 104px; display: flex; flex-direction: column; gap: 16px; }
.pref-card { padding: 18px; }
.pref-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 14px; }
.pulse-dot { width: 8px; height: 8px; border-radius: 50%; background: #a1a1aa; }
.pulse-dot.linked { background: #10b981; box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.18); }
.pref-card p { font-size: 12.5px; color: var(--ink-2); margin-bottom: 12px; line-height: 1.55; }
.pref-btns { display: flex; flex-wrap: wrap; gap: 8px; }

.hot-card { padding: 18px; }
.hot-card h3 { font-family: var(--serif); font-size: 16px; font-weight: 800; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
.hot-list { list-style: none; display: flex; flex-direction: column; gap: 12px; }
.hot-item { display: flex; gap: 10px; align-items: flex-start; }
.hot-info { min-width: 0; }
.rank {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 800;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  margin-top: 2px;
}
.rank.top { background: var(--crimson); color: #fff; }
.hot-title { font-size: 13px; font-weight: 600; line-height: 1.42; }
.hot-item:hover .hot-title { color: var(--crimson); }
.hot-views { font-size: 11px; color: var(--ink-3); }
.empty { padding: 48px 20px; text-align: center; color: var(--ink-2); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.empty-ico { width: 52px; height: 52px; border-radius: 50%; background: var(--surface-soft); color: var(--ink-3); display: grid; place-items: center; }

@media (max-width: 980px) {
  .bento-lead, .content-layout { grid-template-columns: 1fr; }
  .sidebar { position: static; }
}
@media (max-width: 640px) {
  .feed-card { grid-template-columns: 1fr; padding: 14px; }
  .feed-img-wrap { order: -1; }
  .lead-main { min-height: 260px; }
  .lead-overlay { padding: 18px 16px 16px; }
  .side-story { grid-template-columns: 100px 1fr; }
  .side-thumb { width: 100px; height: 74px; }
}
</style>
