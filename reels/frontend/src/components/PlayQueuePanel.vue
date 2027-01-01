<script setup lang="ts">
import type { QueueVideoItem } from '../stores/playQueue'
import CoverImage from './CoverImage.vue'
import ReelIcon from './ReelIcon.vue'

import {ref,watch,nextTick} from 'vue'
const surface=ref<HTMLElement>()
const props=defineProps<{
  items: QueueVideoItem[]
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  play: [id: number]
  promote: [id: number]
  remove: [id: number]
  clear: []
  playNext: []
}>()

watch(()=>props.open,async show=>{
  await nextTick()
  if(show)surface.value?.querySelector<HTMLButtonElement>('.pq-close-btn')?.focus({preventScroll:true})
  else document.querySelector<HTMLElement>('.queue-nav-btn')?.focus({preventScroll:true})
})
function cycle(e:KeyboardEvent){
  if(!matchMedia('(max-width:1080px)').matches)return
  const buttons=Array.from(surface.value?.querySelectorAll<HTMLButtonElement>('button:enabled')||[])
  if(!buttons.length)return
  if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons[buttons.length-1].focus()}
  else if(!e.shiftKey&&document.activeElement===buttons[buttons.length-1]){e.preventDefault();buttons[0].focus()}
}
function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}
</script>

<template>
  <div v-if="open" class="pq-shell" ref="surface" @keydown.tab="cycle" @keydown.space.stop @keydown.enter.stop role="region" aria-label="播放队列">
    <div class="pq-backdrop" aria-hidden="true" @click="emit('close')"></div>
    <section class="pq-card">
      <header class="pq-head">
        <div class="pq-title-wrap">
          <h3>播放队列</h3>
          <span aria-live="polite" class="pq-count">{{ items.length }} 个视频</span>
        </div>
        <div class="pq-head-ops">
          <button
            v-if="items.length > 0"
            type="button"
            class="pq-clear-btn"
            @click="emit('clear')"
          >
            清空
          </button>
          <button
            type="button"
            class="pq-close-btn"
            aria-label="关闭播放队列"
            @click="emit('close')"
          >
            <ReelIcon name="close" :size="15" />
          </button>
        </div>
      </header>

      <div v-if="items.length === 0" class="pq-empty">
        <p>队列中还没有视频</p>
        <small>在「接下来播放」中点击加入按钮，即可安排待播顺序；仅在当前标签页按账号隔离保留。</small>
      </div>

      <div v-else class="pq-list">
        <article
          v-for="(item, idx) in items"
          :key="item.id"
          :class="['pq-row', { 'is-first': idx === 0 }]"
        >
          <span class="pq-idx">{{ idx + 1 }}</span>
          <button
            type="button"
            class="pq-main"
            :aria-label="`立即播放 ${item.title}`"
            @click="emit('play', item.id)"
          >
            <div class="pq-thumb">
              <CoverImage :src="item.posterUrl" :alt="item.title" />
              <span class="pq-dur">{{ formatClock(item.durationSec) }}</span>
            </div>
            <div class="pq-meta">
              <strong class="pq-name">{{ item.title }}</strong>
              <span class="pq-sub">
                <span v-if="idx === 0" class="pq-next-tag">下一条</span>
                <span>{{ item.creatorName }}</span>
              </span>
            </div>
          </button>

          <div class="pq-row-ops">
            <button
              v-if="idx > 0"
              type="button"
              class="pq-op-btn"
              title="设为下一条播放"
              aria-label="设为下一条播放"
              @click="emit('promote', item.id)"
            >
              <ReelIcon name="up" :size="14" />
            </button>
            <button
              type="button"
              data-testid="queue-remove"
              class="pq-op-btn danger"
              title="移出播放队列"
              aria-label="移出播放队列"
              @click="emit('remove', item.id)"
            >
              <ReelIcon name="close" :size="14" />
            </button>
          </div>
        </article>
      </div>

      <footer v-if="items.length > 0" class="pq-foot">
        <button type="button" class="btn btn-rose btn-sm pq-play-next" @click="emit('playNext')">
          <ReelIcon name="play" :size="13" />
          <span>立即播放队列下一条</span>
        </button>
        <small>仅本标签页有效 · 切换账号自动隔离</small>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.pq-shell {
  width: 100%;
  min-width: 0;
}
.pq-backdrop {
  display: none;
}
.pq-card {
  background: #161820;
  border: 1px solid rgba(250, 64, 89, 0.28);
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.34);
}
.pq-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.025);
}
.pq-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.pq-title-wrap h3 {
  font-size: 14.5px;
  font-weight: 700;
  color: #fff;
}
.pq-count {
  font-size: 12px;
  color: #ff8896;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pq-head-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.pq-clear-btn {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.pq-clear-btn:hover {
  color: #fff;
  border-color: rgba(250, 64, 89, 0.45);
  background: rgba(250, 64, 89, 0.14);
}
.pq-close-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.07);
  color: #e4e4ec;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.pq-close-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.pq-empty {
  padding: 20px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pq-empty p {
  font-size: 13.5px;
  font-weight: 600;
  color: #e4e4ec;
}
.pq-empty small {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-3);
}

.pq-list {
  max-height: 310px;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  scrollbar-width: thin;
}
.pq-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid transparent;
  min-width: 0;
}
.pq-row.is-first {
  background: rgba(250, 64, 89, 0.09);
  border-color: rgba(250, 64, 89, 0.24);
}
.pq-idx {
  width: 18px;
  text-align: center;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.pq-row.is-first .pq-idx {
  color: #ff8896;
}
.pq-main {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 9px;
  align-items: center;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  padding: 0;
}
.pq-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 7px;
  overflow: hidden;
  background: #000;
}
.pq-dur {
  position: absolute;
  right: 3px;
  bottom: 3px;
  z-index: 2;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(8, 9, 12, 0.86);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.pq-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.pq-name {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.38;
  color: #f4f4f6;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.pq-main:hover .pq-name {
  color: #ff8896;
}
.pq-sub {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-2);
  min-width: 0;
}
.pq-sub span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pq-next-tag {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--rose);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
}
.pq-row-ops {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.pq-op-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: #d4d4dc;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.pq-op-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.pq-op-btn.danger:hover {
  background: rgba(250, 64, 89, 0.2);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}
.pq-foot {
  padding: 10px 12px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pq-play-next {
  width: 100%;
}
.pq-foot small {
  font-size: 11px;
  color: var(--text-3);
  text-align: center;
}

.pq-main:focus-visible,
.pq-op-btn:focus-visible,
.pq-clear-btn:focus-visible,
.pq-close-btn:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}

/* Tablet & Mobile (<= 1080px): clean floating bottom sheet so opening from top bar is immediately visible without obscuring player or mobile bottom nav */
@media (max-width: 1080px) {
  .pq-shell {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 14px 12px 74px;
  }
  .pq-backdrop {
    display: block;
    position: absolute;
    inset: 0;
    background: rgba(6, 7, 11, 0.62);
    backdrop-filter: blur(4px);
  }
  .pq-card {
    position: relative;
    z-index: 1;
    width: min(560px, 100%);
    max-height: min(62dvh, 460px);
    box-shadow: 0 20px 54px rgba(0, 0, 0, 0.68);
  }
  :global(body:has(.pq-shell)){overflow:hidden}
  .pq-list {
    overscroll-behavior:contain;
    max-height: none;
    flex: 1;
    min-height: 0;
  }
}

@media (max-width: 460px) {
  .pq-shell {
    padding: 10px 10px 68px;
  }
  .pq-main {
    grid-template-columns: 74px minmax(0, 1fr);
    gap: 8px;
  }
  .pq-op-btn {
    width: 32px;
    height: 32px;
  }
}
</style>
