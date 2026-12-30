<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CHANNEL_LABELS, requestEcoAdWithTimeout, type EcoAd } from '../api/client'
import NewsIcon from './NewsIcon.vue'
import { newsSession } from '../stores/session'

const props = defineProps<{
  slotName: 'NEWS_FEED' | 'NEWS_BOTTOM'
  context?: string
  refreshKey?: string | number
}>()

const ad = ref<EcoAd | null>(null)
const dismissed = ref(false)
const cardEl = ref<HTMLElement | null>(null)
let cleanupObserve: (() => void) | null = null
let requestSeq = 0

// 严格区分精准匹配与通投，禁止把通投标成用户兴趣匹配
const attributionText = computed(() => {
  if (!ad.value) return ''
  if (ad.value.reason && ad.value.reason.trim()) return ad.value.reason.trim()
  if (ad.value.matched === true) return '根据你的偏好推荐'
  return '精选品牌推广'
})

function clearObserve() {
  if (typeof cleanupObserve === 'function') {
    try {
      cleanupObserve()
    } catch {
      // ignore sdk cleanup errors
    }
    cleanupObserve = null
  }
}

async function loadAd() {
  const seq = ++requestSeq
  clearObserve()
  dismissed.value = false
  ad.value = null
  const result = await requestEcoAdWithTimeout(props.slotName, 800, props.context)
  if (seq !== requestSeq) return
  if (!result || !result.title) {
    ad.value = null
    return
  }
  ad.value = result
  await nextTick()
  if (seq !== requestSeq || dismissed.value) return
  if (cardEl.value && (window as any).Eco && typeof (window as any).Eco.observe === 'function') {
    const fn = (window as any).Eco.observe(cardEl.value, result)
    if (typeof fn === 'function') cleanupObserve = fn
  }
}

function onAdImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/news/images/news-sports.jpg'
  }
}

// 仅在用户主动点击标题或明确落地按钮时触发广告点击与跳转，点击卡片空白/关闭/原因不误触发
function handleExplicitClick() {
  if (!ad.value) return
  const eco = (window as any).Eco
  if (eco && typeof eco.click === 'function') {
    eco.click(ad.value)

  }
}

function dismissAd() {
  clearObserve()
  dismissed.value = true
}

onMounted(() => {
  if (newsSession.loaded) loadAd()
})
watch(
  () => [newsSession.loaded, props.refreshKey, newsSession.me.linked, newsSession.me.id],
  ([loaded]) => {
    if (loaded) loadAd()
  }
)
onBeforeUnmount(() => {
  requestSeq++
  clearObserve()
})
</script>

<template>
  <!-- 无合格广告或用户关闭时彻底收起，不留白框 -->
  <article
    v-if="ad && !dismissed"
    ref="cardEl"
    :class="['eco-ad-card', slotName === 'NEWS_BOTTOM' ? 'bottom-variant' : 'feed-variant']"
    role="region"
    aria-label="品牌推广"
  >
    <div class="ad-thumb-wrap">
      <img :src="ad.image" :alt="ad.title" class="ad-thumb" @error="onAdImgError" />
      <span class="ad-tag">广告</span>
    </div>
    <div class="ad-body">
      <div class="ad-top-row">
        <span class="ad-brand">{{ ad.brand || '品牌推广' }}</span>
        <span v-if="ad.category" :class="['ch-badge', `ch-${ad.category}`]">
          {{ CHANNEL_LABELS[ad.category] || ad.category }}
        </span>
        <button type="button" class="ad-close" aria-label="收起广告" title="收起此推广" @click="dismissAd">
          <NewsIcon name="close" :size="12" />
          <span>关闭</span>
        </button>
      </div>
      <h3
        class="ad-title"
        role="button"
        tabindex="0"
        @click="handleExplicitClick"
        @keydown.enter="handleExplicitClick"
      >
        {{ ad.title }}
      </h3>
      <div class="ad-foot">
        <span :class="['ad-hint', { matched: ad.matched === true }]">
          <NewsIcon v-if="ad.matched === true" name="sparkles" :size="12" />
          <span>{{ attributionText }}</span>
        </span>
        <button type="button" class="ad-cta-btn" @click="handleExplicitClick">
          <span>查看商品 · {{ ad.brand || '星选商城' }}</span>
          <NewsIcon name="arrow-right" :size="13" />
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.eco-ad-card {
  display: grid;
  grid-template-columns: 210px 1fr;
  gap: 18px;
  padding: 16px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e7dfd1;
  border-left: 3px solid #d97706;
  transition: box-shadow 0.18s ease, border-color 0.18s ease;
}
.eco-ad-card:hover {
  box-shadow: var(--shadow-md);
  border-color: #d6c5ab;
}
.bottom-variant {
  grid-template-columns: 240px 1fr;
  padding: 18px;
}
.ad-thumb-wrap {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface-soft);
}
.ad-thumb { width: 100%; height: 100%; object-fit: cover; }
.ad-tag {
  position: absolute;
  left: 8px;
  top: 8px;
  background: rgba(20, 20, 22, 0.8);
  color: #f4f4f5;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  letter-spacing: 0.04em;
}
.ad-body {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}
.ad-top-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ad-brand { font-size: 12px; font-weight: 700; color: var(--ink-2); }
.ad-close {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid var(--border);
  background: var(--paper);
  color: var(--ink-3);
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  cursor: pointer;
}
.ad-close:hover { color: var(--ink); border-color: var(--ink-3); }
.ad-title {
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.38;
  color: var(--ink);
  cursor: pointer;
}
.ad-title:hover { color: var(--crimson); }
.ad-foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.ad-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ink-3);
}
.ad-hint.matched { color: #b45309; font-weight: 600; }
.ad-cta-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: var(--crimson);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}
.ad-cta-btn:hover { background: var(--crimson); color: #fff; border-color: var(--crimson); }
@media (max-width: 680px) {
  .eco-ad-card, .bottom-variant { grid-template-columns: 1fr; gap: 12px; }
}
</style>
