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
let cleanupObserve: (() => void) | null = null

// 严格区分精准匹配与通投，禁止把通投标成用户兴趣匹配
const attributionText = computed(() => {
  if (props.ad.reason && props.ad.reason.trim()) return props.ad.reason.trim()
  if (props.ad.matched === true) return '根据你的偏好推荐'
  return '精选品牌推广'
})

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

// 仅在点击明确落地按钮或推广标题时触发广告点击与跳转，点击背景/跳过/标签不误触发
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
  stopObserve()
  emit('skip')
}

onMounted(syncObserve)
watch(() => [props.active, props.ad.token], syncObserve)
onBeforeUnmount(stopObserve)
</script>

<template>
  <div ref="cardEl" :class="['ad-stage', { compact }]" role="region" aria-label="品牌推广">
    <img :src="ad.image" :alt="ad.title" class="ad-bg-blur" @error="onImgError" />
    <div class="ad-vignette"></div>

    <div class="ad-top">
      <span class="ad-badge">广告 · {{ ad.brand || '品牌推广' }}</span>
      <button class="skip-btn" type="button" @click="handleSkip">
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
      <div :class="['ad-match-hint', { matched: ad.matched === true }]">
        <ReelIcon v-if="ad.matched === true" name="sparkles" :size="13" />
        <span>{{ attributionText }}</span>
      </div>
      <h2
        class="ad-title"
        role="button"
        tabindex="0"
        @click="handleExplicitClick"
        @keydown.enter="handleExplicitClick"
      >
        {{ ad.title }}
      </h2>
      <button class="ad-cta-btn" type="button" @click="handleExplicitClick">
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
}
.ad-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(8, 9, 12, 0.56) 0%, rgba(8, 9, 12, 0.16) 42%, rgba(8, 9, 12, 0.94) 100%);
}
.ad-top {
  position: relative;
  z-index: 3;
  padding: 14px 14px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.ad-badge {
  background: rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.skip-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(8, 9, 12, 0.52);
  backdrop-filter: blur(8px);
  color: #fff;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.skip-btn:hover { background: rgba(255, 255, 255, 0.2); }
.ad-center {
  position: relative;
  z-index: 3;
  padding: 12px 20px;
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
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
.ad-stage.compact .ad-visual-frame { max-height: 180px; }
.ad-product-img { width: 100%; height: 100%; object-fit: cover; }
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
.ad-bottom { position: relative; z-index: 3; padding: 0 18px 20px; }
.ad-match-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.74);
  font-weight: 600;
  margin-bottom: 6px;
}
.ad-match-hint.matched { color: #fde68a; }
.ad-title {
  font-size: 19px;
  font-weight: 800;
  line-height: 1.32;
  margin-bottom: 12px;
  cursor: pointer;
}
.ad-stage.compact .ad-title { font-size: 15.5px; }
.ad-title:hover { color: #fda4af; }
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
  box-shadow: 0 10px 26px rgba(244, 63, 94, 0.36);
  transition: background-color 0.16s, transform 0.16s;
}
.ad-cta-btn:hover { background: var(--rose-hover); transform: translateY(-1px); }
</style>
