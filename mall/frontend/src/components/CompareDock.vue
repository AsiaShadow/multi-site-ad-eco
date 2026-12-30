<script setup lang="ts">
import Icon from './Icon.vue'
import {
  clearCompare,
  compareStore,
  openComparePanel,
  removeCompareItem
} from '../stores/compare'

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}
</script>

<template>
  <transition name="dock-slide">
    <aside
      v-if="compareStore.seeds.length > 0 && !compareStore.panelOpen"
      class="compare-dock"
      aria-label="商品对比栏"
    >
      <div class="dock-inner">
        <div class="dock-head">
          <span class="dock-ico"><Icon name="compare" :size="15" /></span>
          <div class="dock-meta">
            <strong>商品对比栏</strong>
            <span class="num">{{ compareStore.seeds.length }} / 4 件</span>
          </div>
        </div>

        <div class="dock-slots">
          <div v-for="s in compareStore.seeds" :key="s.id" class="dock-chip">
            <img :src="s.coverImage" :alt="s.title" class="chip-img" @error="onImgError" />
            <div class="chip-info">
              <span class="chip-title">{{ s.title }}</span>
              <span v-if="s.price != null" class="chip-price num">¥{{ s.price.toLocaleString('zh-CN') }}</span>
            </div>
            <button
              type="button"
              class="chip-del"
              :aria-label="`移出对比：${s.title}`"
              @click="removeCompareItem(s.id)"
            >
              <Icon name="close" :size="12" />
            </button>
          </div>

          <div
            v-for="n in Math.max(0, 2 - compareStore.seeds.length)"
            :key="`empty-${n}`"
            class="dock-placeholder"
          >
            再选 1 件即可对比
          </div>
        </div>

        <div class="dock-actions">
          <button type="button" class="btn btn-ghost btn-sm" @click="clearCompare">清空</button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="compareStore.seeds.length < 2"
            @click="openComparePanel"
          >
            <Icon name="compare" :size="14" />
            <span>{{ compareStore.seeds.length >= 2 ? `开始对比 (${compareStore.seeds.length})` : '还差 1 件' }}</span>
          </button>
        </div>
      </div>
    </aside>
  </transition>
</template>

<style scoped>
.compare-dock {
  position: fixed;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  z-index: 80;
  width: min(980px, calc(100vw - 28px));
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(16px);
  border: 1px solid var(--border-strong);
  border-radius: 18px;
  box-shadow: var(--shadow-lg);
  padding: 10px 14px;
}
.dock-inner {
  display: flex;
  align-items: center;
  gap: 14px;
  justify-content: space-between;
}
.dock-head {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-shrink: 0;
}
.dock-ico {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--ink);
  color: #fff;
  display: grid;
  place-items: center;
}
.dock-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.dock-meta strong { font-size: 13px; }
.dock-meta span { font-size: 11px; color: var(--ink-3); }

.dock-slots {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  gap: 8px;
}
.dock-chip {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  min-width: 0;
}
.chip-img {
  width: 34px;
  height: 34px;
  border-radius: 7px;
  object-fit: cover;
  flex-shrink: 0;
}
.chip-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.chip-title {
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip-price {
  font-size: 11px;
  font-weight: 700;
  color: var(--accent);
}
.chip-del {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.chip-del:hover { background: var(--surface-soft); color: var(--ink); }

.dock-placeholder {
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
  display: grid;
  place-items: center;
  font-size: 11.5px;
  color: var(--ink-3);
  padding: 8px;
  min-height: 46px;
}

.dock-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.dock-slide-enter-active,
.dock-slide-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.dock-slide-enter-from,
.dock-slide-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}

@media (max-width: 820px) {
  .compare-dock {
    bottom: 10px;
    padding: 9px 12px;
  }
  .dock-inner {
    flex-wrap: wrap;
    gap: 8px;
  }
  .dock-slots {
    order: 3;
    flex-basis: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dock-placeholder { display: none; }
}
</style>
