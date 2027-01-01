<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CHANNEL_LABELS, requestEcoAdWithTimeout, type EcoAd } from '../api/client'
import NewsIcon from './NewsIcon.vue'
import { newsSession, openPrivacyPanel } from '../stores/session'

const props = defineProps<{
  slotName: 'NEWS_FEED' | 'NEWS_BOTTOM'
  context?: string
  refreshKey?: string | number
}>()

const web = ref<{site:string;category:string}|null>(null)
const ad = ref<EcoAd | null>(null)
const dismissed = ref(false)
const expanded = ref(false)
const changing = ref(false)
const cardEl = ref<HTMLElement | null>(null)
const explainBtnEl = ref<HTMLButtonElement | null>(null)
const reasonPanelId = `news-ad-why-${Math.random().toString(36).slice(2, 8)}`

let cleanupObserve: (() => void) | null = null
let requestSeq = 0

function onPreferenceChange() {
  requestSeq++
  clearObserve()
  ad.value = null
  web.value = null
  changing.value = !dismissed.value
}

function onClosed() {
  if (changing.value) {
    changing.value = false
    void loadAd()
  }
}

const isPersonalized = computed(() => ad.value?.matched === true)

// 严格区分已授权兴趣推荐与非个性化投放，禁止将通投或语境投放表述为个人兴趣匹配，不展示任何用户足迹
const attributionText = computed(() => {
  if (!ad.value) return ''
  if (ad.value.reason && ad.value.reason.trim()) return ad.value.reason.trim()
  if (isPersonalized.value) return '依据已授权偏好推荐'
  return '非个性化 · 按当前页面主题或通用推广展示'
})

const attributionDetail = computed(() => {
  if (isPersonalized.value) {
    return '本推广依据你在已授权范围内的近期偏好匹配，页面不展示具体浏览或购物足迹；你可随时在隐私设置中关闭个性化或撤回授权。'
  }
  return '这是一条非个性化广告，按当前文章主题或通用推广展示。'
})

const reasonSummaryText = computed(() => {
  const raw = attributionText.value.replace(/[。.\s]+$/, '')
  return raw ? `${raw}。${attributionDetail.value}` : attributionDetail.value
})

const destinationHost = computed(() => {
  if (!ad.value?.url) return ''
  try {
    return new URL(ad.value.url, window.location.origin).host
  } catch {
    return ''
  }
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
  expanded.value = false
  ad.value = null
  web.value = null
  const placement = !newsSession.me.id && await (window as any).Eco?.web?.(props.context)
  if (seq !== requestSeq) return
  if (placement) { web.value = placement; return }
  const result = await requestEcoAdWithTimeout(props.slotName, 2000, props.context)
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

// 仅在用户主动点击标题或明确落地按钮时触发广告点击与计费，点击卡片空白/关闭/原因说明绝不误触发
function handleExplicitClick() {
  if (!ad.value) return
  const eco = (window as any).Eco
  if (eco && typeof eco.click === 'function') {
    eco.click(ad.value)
  }
}

function toggleReason(e: Event) {
  e.stopPropagation()
  expanded.value = !expanded.value
}

function closeReason(e?: Event) {
  e?.stopPropagation()
  expanded.value = false
  explainBtnEl.value?.focus()
}

function onCardEsc(e: KeyboardEvent) {
  if (!expanded.value) return
  e.stopPropagation()
  closeReason()
}

function handleOpenPrivacy(e: Event) {
  e.stopPropagation()
  expanded.value = false
  openPrivacyPanel()
}

function dismissAd(e: Event) {
  e.stopPropagation()
  expanded.value = false
  clearObserve()
  dismissed.value = true
}

onMounted(() => {
  window.addEventListener('privacy-updated', onPreferenceChange)
  window.addEventListener('privacy-closed', onClosed)
  if (newsSession.loaded) loadAd()
})

watch(
  () => [newsSession.loaded, props.refreshKey, newsSession.me.linked, newsSession.me.id],
  ([loaded]) => {
    if (loaded) loadAd()
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('privacy-updated', onPreferenceChange)
  window.removeEventListener('privacy-closed', onClosed)
  requestSeq++
  clearObserve()
})
</script>

<template>
  <!-- 无合格广告或用户关闭时彻底收起，不留白框 -->
  <div v-if="web" class="adpulse-ad" :data-site="web.site" :data-slot="slotName" :data-category="web.category"></div>
  <article
    v-else-if="ad && !dismissed"
    ref="cardEl"
    data-testid="ad-card"
    :data-slot="slotName"
    :class="['eco-ad-card', slotName === 'NEWS_BOTTOM' ? 'bottom-variant' : 'feed-variant']"
    role="region"
    aria-label="品牌推广"
    @keydown.esc="onCardEsc"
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
        <span
          v-if="!isPersonalized"
          data-testid="ad-nonpersonalized"
          class="ad-mode-pill non-pers"
        >
          非个性化
        </span>
        <span v-else class="ad-mode-pill pers">已授权推荐</span>
        <button
          type="button"
          data-testid="ad-dismiss"
          class="ad-close"
          aria-label="关闭此广告"
          title="关闭此推广（不计广告点击）"
          @click="dismissAd"
        >
          <NewsIcon name="close" :size="12" />
          <span>关闭</span>
        </button>
      </div>

      <h3
        class="ad-title"
        role="button"
        tabindex="0"
        @click="handleExplicitClick"
        @keydown.enter.prevent="handleExplicitClick"
        @keydown.space.prevent="handleExplicitClick"
      >
        {{ ad.title }}
      </h3>

      <div class="ad-foot">
        <span :class="['ad-hint', { matched: isPersonalized }]">
          <NewsIcon v-if="isPersonalized" name="sparkles" :size="12" />
          <NewsIcon v-else name="shield" :size="12" />
          <span>{{ attributionText }}</span>
        </span>
        <button
          ref="explainBtnEl"
          type="button"
          data-testid="ad-why-toggle"
          class="explain-ad"
          :aria-expanded="expanded"
          :aria-controls="reasonPanelId"
          @click="toggleReason"
        >
          {{ expanded ? '收起说明' : '为什么看到这条广告？' }}
        </button>
        <button
          type="button"
          data-testid="ad-cta"
          class="ad-cta-btn"
          @click="handleExplicitClick"
        >
          <span>查看商品 · {{ ad.brand || '星选商城' }}</span>
          <NewsIcon name="arrow-right" :size="13" />
        </button>
      </div>

      <div
        v-if="expanded"
        :id="reasonPanelId"
        data-testid="ad-why-panel"
        class="ad-reason"
        role="region"
        aria-label="广告展示原因说明"
        @click.stop
      >
        <div class="ad-reason-head">
          <strong>推广方：{{ ad.brand || '广告主' }}</strong>
          <span :class="['ad-reason-tag', isPersonalized ? 'pers' : 'non-pers']">
            {{ isPersonalized ? '已授权兴趣推荐' : '非个性化投放' }}
          </span>
        </div>
        <p class="ad-reason-line">{{ reasonSummaryText }}</p>
        <div v-if="destinationHost" class="ad-dest-row">
          <span>点击查看商品后将前往</span>
          <code>{{ destinationHost }}</code>
        </div>
        <p class="ad-safe-note">查看说明、管理隐私或关闭本广告都不会记为广告点击。</p>
        <div class="ad-reason-acts">
          <button
            type="button"
            data-testid="ad-why-privacy"
            class="ad-reason-link"
            @click="handleOpenPrivacy"
          >
            <NewsIcon name="shield" :size="13" />
            <span>管理隐私与推荐 →</span>
          </button>
          <button
            type="button"
            data-testid="ad-why-close"
            class="ad-reason-close"
            @click="closeReason"
          >
            收起说明
          </button>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.eco-ad-card {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 18px;
  padding: 16px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e7dfd1;
  border-left: 3px solid #d97706;
  min-width: 0;
  max-width: 100%;
  transition: box-shadow 0.18s ease, border-color 0.18s ease;
}
.eco-ad-card:hover {
  box-shadow: var(--shadow-md);
  border-color: #d6c5ab;
}
.bottom-variant {
  grid-template-columns: 240px minmax(0, 1fr);
  padding: 18px;
}
.ad-thumb-wrap {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface-soft);
}
.ad-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ad-tag {
  position: absolute;
  left: 8px;
  top: 8px;
  background: rgba(20, 20, 22, 0.82);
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
.ad-top-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.ad-brand {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
}
.ad-mode-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
}
.ad-mode-pill.non-pers {
  background: #f1f5f9;
  color: #475569;
  border: 1px solid #cbd5e1;
}
.ad-mode-pill.pers {
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fde68a;
}
.ad-close {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  border: 1px solid var(--border-strong);
  background: var(--paper);
  color: var(--ink-2);
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 999px;
  cursor: pointer;
}
.ad-close:hover {
  color: var(--ink);
  border-color: var(--ink-2);
  background: #f1f5f9;
}
.ad-title {
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.38;
  color: var(--ink);
  cursor: pointer;
  overflow-wrap: anywhere;
  border-radius: 4px;
}
.ad-title:hover {
  color: var(--crimson);
}
.ad-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px 12px;
  flex-wrap: wrap;
}
.ad-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ink-3);
  min-width: 0;
  overflow-wrap: anywhere;
}
.ad-hint.matched {
  color: #b45309;
  font-weight: 600;
}
.explain-ad {
  border: 0;
  background: none;
  padding: 4px 2px;
  color: #475569;
  font-weight: 600;
  cursor: pointer;
  font-size: 12.5px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.explain-ad:hover {
  color: var(--crimson);
}
.ad-cta-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: var(--crimson);
  padding: 6px 13px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  max-width: 100%;
  overflow-wrap: anywhere;
  transition: background-color 0.15s, color 0.15s;
}
.ad-cta-btn:hover {
  background: var(--crimson);
  color: #fff;
  border-color: var(--crimson);
}

.ad-reason {
  padding: 12px 14px;
  margin-top: 4px;
  background: #f5f7fa;
  border: 1px solid #dde3ec;
  border-radius: 10px;
  color: #334155;
  font-size: 12.5px;
  line-height: 1.65;
  display: flex;
  flex-direction: column;
  gap: 7px;
  overflow-wrap: anywhere;
}
.ad-reason-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.ad-reason-head strong {
  color: var(--ink);
  font-size: 13px;
}
.ad-reason-tag {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.ad-reason-tag.non-pers {
  background: #e2e8f0;
  color: #334155;
}
.ad-reason-tag.pers {
  background: #fef3c7;
  color: #92400e;
}
.ad-reason-line {
  margin: 0;
}
.ad-dest-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: #475569;
}
.ad-dest-row code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: #fff;
  border: 1px solid #cbd5e1;
  color: var(--ink);
  word-break: break-all;
}
.ad-safe-note {
  margin: 0;
  font-size: 11.5px;
  color: #64748b;
}
.ad-reason-acts {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 4px;
  border-top: 1px solid #e2e8f0;
}
.ad-reason-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  background: none;
  padding: 4px 0;
  color: #9c211a;
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
}
.ad-reason-link:hover {
  text-decoration: underline;
}
.ad-reason-close {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #475569;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.ad-reason-close:hover {
  color: var(--ink);
  border-color: var(--ink-2);
}

.ad-title:focus-visible,
.ad-close:focus-visible,
.explain-ad:focus-visible,
.ad-cta-btn:focus-visible,
.ad-reason-link:focus-visible,
.ad-reason-close:focus-visible {
  outline: 2px solid var(--crimson);
  outline-offset: 2px;
}

@media (max-width: 680px) {
  .eco-ad-card,
  .bottom-variant {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 14px;
  }
  .ad-title {
    font-size: 16.5px;
  }
}

@media (max-width: 460px) {
  .ad-cta-btn {
    width: 100%;
    padding: 8px 12px;
  }
  .ad-reason {
    padding: 10px 12px;
  }
}
</style>
