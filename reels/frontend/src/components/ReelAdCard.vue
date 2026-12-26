<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CAT_LABELS, type EcoAd } from '../api/client'
import ReelIcon from './ReelIcon.vue'

const props = defineProps<{
  ad: EcoAd
  active: boolean
}>()

const emit = defineEmits<{
  (e: 'skip'): void
}>()

const cardEl = ref<HTMLElement | null>(null)
let cleanupObserve: (() => void) | null = null

// 严格区分精准匹配与通投，禁止把通投标成用户兴趣匹配
const attributionText = computed(() => {
  if (props.ad.reason && props.ad.reason.trim()) return props.ad.reason.trim()
  if (props.ad.matched === true) return '根据你的近期浏览偏好推荐'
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

function handleClick() {
  const eco = (window as any).Eco
  if (eco && typeof eco.click === 'function') {
    eco.click(props.ad)
  } else if (props.ad.url) {
    window.open(props.ad.url, '_blank')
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
  <div ref="cardEl" class="ad-stage" role="region" aria-label="品牌推广" @click="handleClick">
    <img :src="ad.image" :alt="ad.title" class="ad-bg-blur" @error="onImgError" />
    <div class="ad-vignette"></div>

    <div class="ad-top">
      <span class="ad-badge">广告 · {{ ad.brand || '星选商城' }}</span>
      <button class="skip-btn" type="button" @click="handleSkip">
        <span>跳过</span>
        <ReelIcon name="down" :size="14" />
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
      <h2 class="ad-title">{{ ad.title }}</h2>
      <button class="ad-cta-btn" type="button" @click.stop="handleClick">
        <span>查看商品详情</span>
        <ReelIcon name="arrow-right" :size="16" />
      </button>
      <p class="ad-sub-note">来自星选商城官方旗舰直供</p>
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
  cursor: pointer;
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
  padding: 16px 16px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.ad-badge {
  background: rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 11.5px;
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
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.skip-btn:hover { background: rgba(255, 255, 255, 0.2); }
.ad-center {
  position: relative;
  z-index: 3;
  padding: 12px 24px;
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
}
.ad-visual-frame {
  position: relative;
  width: 100%;
  max-width: 360px;
  max-height: 44vh;
  max-height: 44dvh;
  aspect-ratio: 4 / 3;
  border-radius: 18px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 26px 64px rgba(0, 0, 0, 0.56);
}
.ad-product-img { width: 100%; height: 100%; object-fit: cover; }
.ad-cat-pill {
  position: absolute;
  left: 12px;
  bottom: 12px;
  background: rgba(8, 9, 12, 0.72);
  backdrop-filter: blur(6px);
  color: var(--cyan);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.ad-bottom {
  position: relative;
  z-index: 3;
  padding: 0 22px 24px;
}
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
  font-size: 20px;
  font-weight: 800;
  line-height: 1.32;
  margin-bottom: 14px;
}
.ad-cta-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 13px 18px;
  border-radius: 12px;
  border: none;
  background: var(--rose);
  color: #fff;
  font-size: 14.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 12px 28px rgba(244, 63, 94, 0.38);
  transition: background-color 0.16s, transform 0.16s;
}
.ad-cta-btn:hover { background: var(--rose-hover); transform: translateY(-1px); }
.ad-sub-note {
  margin-top: 8px;
  text-align: center;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.56);
}
</style>
