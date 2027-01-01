<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CAT_LABELS, type EcoAd } from '../api/client'
import ReelIcon from './ReelIcon.vue'

const props = defineProps<{
  ad: EcoAd
  active: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  (e: 'skip'): void
}>()

const cardEl = ref<HTMLElement | null>(null)
const whyOpen = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const whyPanelId = `reel-ad-why-${Math.random().toString(36).slice(2, 8)}`

let cleanupObserve: (() => void) | null = null

const isPersonalized = computed(() => props.ad.matched === true)

const destination = computed(() => {
  try {
    return new URL(props.ad.url || '', window.location.origin).host
  } catch {
    return ''
  }
})

// 严格区分已授权兴趣推荐与非个性化投放，禁止将通投或语境投放表述为个人兴趣匹配，不展示任何用户足迹
const attributionText = computed(() => {
  if (props.ad.reason && props.ad.reason.trim()) return props.ad.reason.trim()
  if (isPersonalized.value) return '依据你授权的兴趣匹配'
  return '非个性化 · 当前内容语境或通投'
})

const attributionSummary = computed(() => {
  if (isPersonalized.value) {
    return '本广告依据你在已授权范围内的近期偏好展示，页面不展示具体观看或购物足迹；你可随时在隐私设置中关闭个性化或撤回授权。'
  }
  return '这是一条非个性化广告，按当前频道主题或通用推广展示。你可以在隐私设置中管理偏好。'
})

function closeInfo(e?: Event) {
  e?.stopPropagation()
  whyOpen.value = false
  trigger.value?.focus()
}

function onCardEsc(e: KeyboardEvent) {
  if (!whyOpen.value) return
  e.stopPropagation()
  closeInfo()
}

function openPrivacy(e: Event) {
  e.stopPropagation()
  whyOpen.value = false
  window.dispatchEvent(new Event('open-privacy'))
}

function toggleWhy(e: Event) {
  e.stopPropagation()
  whyOpen.value = !whyOpen.value
}

function stopObserve() {
  if (typeof cleanupObserve === 'function') {
    try {
      cleanupObserve()
    } catch {
      // ignore
    }
    cleanupObserve = null
  }
}

async function syncObserve() {
  stopObserve()
  if (!props.active) return
  await nextTick()
  const eco = (window as any).Eco
  if (cardEl.value && eco && typeof eco.observe === 'function') {
    const fn = eco.observe(cardEl.value, props.ad)
    if (typeof fn === 'function') cleanupObserve = fn
  }
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/reels/media/poster-sports.jpg'
  }
}

// 仅在点击明确落地按钮或推广标题时触发广告点击与计费，点击背景/跳过/关闭/原因说明绝不误触发
function handleExplicitClick() {
  const eco = (window as any).Eco
  if (eco && typeof eco.click === 'function') {
    eco.click(props.ad)
  } else if (props.ad.url) {
    window.open(props.ad.url, '_blank', 'noopener,noreferrer')
  }
}

function handleSkip(e: Event) {
  e.stopPropagation()
  whyOpen.value = false
  stopObserve()
  emit('skip')
}

onMounted(syncObserve)
watch(
  () => [props.active, props.ad.token],
  () => {
    whyOpen.value = false
    syncObserve()
  }
)
onBeforeUnmount(stopObserve)
</script>

<template>
  <div
    ref="cardEl"
    data-testid="ad-card"
    :class="['ad-stage', { compact }]"
    role="region"
    aria-label="品牌推广"
    @keydown.esc="onCardEsc"
  >
    <img :src="ad.image" :alt="ad.title" class="ad-bg-blur" @error="onImgError" />
    <div class="ad-vignette"></div>

    <div class="ad-top">
      <div class="ad-top-badges">
        <span class="ad-badge">广告 · {{ ad.brand || '品牌推广' }}</span>
        <span
          v-if="!isPersonalized"
          data-testid="ad-nonpersonalized"
          class="ad-mode-badge non-pers"
        >
          非个性化
        </span>
      </div>
      <button
        type="button"
        data-testid="ad-dismiss"
        class="skip-btn"
        :aria-label="compact ? '关闭推广广告' : '跳过推广广告'"
        :title="compact ? '关闭推广（不计广告点击）' : '跳过此广告（不计广告点击）'"
        @click="handleSkip"
      >
        <span>{{ compact ? '关闭' : '跳过' }}</span>
        <ReelIcon :name="compact ? 'close' : 'down'" :size="13" />
      </button>
    </div>

    <div class="ad-center">
      <div class="ad-visual-frame">
        <img :src="ad.image" :alt="ad.title" class="ad-product-img" @error="onImgError" />
        <span v-if="ad.category" class="ad-cat-pill">
          {{ CAT_LABELS[ad.category] || ad.category }}严选
        </span>
      </div>
    </div>

    <div class="ad-bottom">
      <div class="ad-reason-row">
        <div :class="['ad-match-hint', { matched: isPersonalized }]">
          <ReelIcon v-if="isPersonalized" name="sparkles" :size="13" />
          <ReelIcon v-else name="shield" :size="12" />
          <span>{{ attributionText }}</span>
        </div>
        <button
          ref="trigger"
          type="button"
          data-testid="ad-why-toggle"
          class="ad-why-btn"
          :aria-expanded="whyOpen"
          :aria-controls="whyPanelId"
          @click="toggleWhy"
        >
          <ReelIcon name="shield" :size="12" />
          <span>{{ whyOpen ? '收起说明' : '为什么看到' }}</span>
        </button>
      </div>

      <div
        v-if="whyOpen"
        :id="whyPanelId"
        data-testid="ad-why-panel"
        class="ad-why-panel"
        role="region"
        aria-label="广告原因说明"
        @click.stop
      >
        <div class="ad-why-head">
          <strong>推广方 · {{ ad.brand || '品牌推广' }}</strong>
          <span :class="['ad-why-mode', isPersonalized ? 'pers' : 'non-pers']">
            {{ isPersonalized ? '已授权兴趣推荐' : '非个性化投放' }}
          </span>
        </div>
        <p>{{ attributionSummary }}</p>
        <div v-if="destination" class="ad-host">
          点击查看商品后将前往 <b>{{ destination }}</b>
        </div>
        <p class="ad-why-safe">展开说明、管理隐私或{{ compact ? '关闭' : '跳过' }}广告都不会记为广告点击。</p>
        <div class="ad-why-acts">
          <button
            type="button"
            data-testid="ad-why-privacy"
            class="ad-why-link"
            @click="openPrivacy"
          >
            <ReelIcon name="shield" :size="12" />
            <span>管理隐私与广告设置</span>
          </button>
          <button
            type="button"
            data-testid="ad-why-close"
            class="ad-why-close"
            @click="closeInfo"
          >
            收起
          </button>
        </div>
      </div>

      <h2
        class="ad-title"
        role="button"
        tabindex="0"
        @click="handleExplicitClick"
        @keydown.enter.stop.prevent="handleExplicitClick"
        @keydown.space.stop.prevent="handleExplicitClick"
      >
        {{ ad.title }}
      </h2>
      <button
        type="button"
        data-testid="ad-cta"
        class="ad-cta-btn"
        @click="handleExplicitClick"
      >
        <span>查看商品 · {{ ad.brand || '星选商城' }}</span>
        <ReelIcon name="arrow-right" :size="15" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.ad-stage {
  position: relative;
  width: 100%;
  height: 100%;
  background: #0d1017;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}
.ad-stage.compact {
  border-radius: 14px;
  border: 1px solid var(--border);
  height: auto;
  min-height: 290px;
}
.ad-bg-blur {
  position: absolute;
  inset: -24px;
  width: calc(100% + 48px);
  height: calc(100% + 48px);
  object-fit: cover;
  filter: blur(30px) brightness(0.42);
  transform: scale(1.08);
  pointer-events: none;
}
.ad-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(8, 9, 12, 0.56) 0%, rgba(8, 9, 12, 0.16) 42%, rgba(8, 9, 12, 0.94) 100%);
  pointer-events: none;
}
.ad-top {
  position: relative;
  z-index: 3;
  padding: 14px 14px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ad-top-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.ad-badge {
  background: rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.ad-mode-badge {
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.3;
}
.ad-mode-badge.non-pers {
  background: rgba(148, 163, 184, 0.22);
  border: 1px solid rgba(203, 213, 225, 0.34);
  color: #e2e8f0;
}
.skip-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(8, 9, 12, 0.62);
  backdrop-filter: blur(8px);
  color: #fff;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
.skip-btn:hover {
  background: rgba(255, 255, 255, 0.2);
}
.ad-center {
  position: relative;
  z-index: 3;
  padding: 12px 20px;
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
  min-height: 0;
}
.ad-visual-frame {
  position: relative;
  width: 100%;
  max-width: 350px;
  max-height: 44dvh;
  aspect-ratio: 4 / 3;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.52);
}
.ad-stage.compact .ad-visual-frame {
  max-height: 180px;
}
.ad-product-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ad-cat-pill {
  position: absolute;
  left: 10px;
  bottom: 10px;
  background: rgba(8, 9, 12, 0.72);
  backdrop-filter: blur(6px);
  color: var(--cyan);
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.ad-bottom {
  position: relative;
  z-index: 3;
  padding: 0 18px 20px;
  min-width: 0;
}
.ad-stage button:focus-visible,
.ad-title:focus-visible {
  outline: 2px solid #ffffff;
  outline-offset: 2px;
}
.ad-reason-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.ad-match-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.82);
  font-weight: 600;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ad-match-hint.matched {
  color: #fde68a;
}
.ad-why-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(8, 9, 12, 0.58);
  color: #e4e6ed;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
.ad-why-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}
.ad-why-panel {
  margin-bottom: 10px;
  padding: 11px 12px;
  border-radius: 10px;
  background: rgba(12, 14, 20, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(10px);
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 36dvh;
  overflow-y: auto;
  overflow-wrap: anywhere;
}
.ad-stage.compact .ad-why-panel {
  max-height: none;
}
.ad-why-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.ad-why-head strong {
  font-size: 12.5px;
  color: #fff;
}
.ad-why-mode {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
}
.ad-why-mode.non-pers {
  background: rgba(148, 163, 184, 0.2);
  color: #cbd5e1;
}
.ad-why-mode.pers {
  background: rgba(251, 191, 36, 0.2);
  color: #fde68a;
}
.ad-why-panel p {
  font-size: 12px;
  line-height: 1.55;
  color: #d4d6e0;
  margin: 0;
}
.ad-why-safe {
  font-size: 11.5px !important;
  color: #9ca3af !important;
}
.ad-host {
  font-size: 12px;
  overflow-wrap: anywhere;
  color: #e3ecff;
}
.ad-host b {
  margin-left: 5px;
  word-break: break-all;
}
.ad-why-acts {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}
.ad-why-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(45, 212, 191, 0.42);
  background: rgba(45, 212, 191, 0.14);
  color: #5eead4;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.ad-why-link:hover {
  background: rgba(45, 212, 191, 0.24);
  color: #fff;
}
.ad-why-close {
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #d4d4dc;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  cursor: pointer;
}
.ad-why-close:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.14);
}
.ad-title {
  font-size: 19px;
  font-weight: 800;
  line-height: 1.32;
  margin-bottom: 12px;
  cursor: pointer;
  overflow-wrap: anywhere;
  border-radius: 4px;
}
.ad-stage.compact .ad-title {
  font-size: 15.5px;
}
.ad-title:hover {
  color: #fda4af;
}
.ad-cta-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 16px;
  border-radius: 12px;
  border: none;
  background: var(--rose);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  max-width: 100%;
  overflow-wrap: anywhere;
  box-shadow: 0 10px 26px rgba(244, 63, 94, 0.36);
  transition: background-color 0.16s, transform 0.16s;
}
.ad-cta-btn:hover {
  background: var(--rose-hover);
  transform: translateY(-1px);
}

@media (max-width: 460px) {
  .ad-top {
    padding: 10px 10px 0;
  }
  .ad-center {
    padding: 10px 14px;
  }
  .ad-bottom {
    padding: 0 14px 16px;
  }
  .ad-title {
    font-size: 16.5px;
  }
  .ad-cta-btn {
    padding: 10px 14px;
    font-size: 13.5px;
  }
}
</style>
