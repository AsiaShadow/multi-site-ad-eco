<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CAT_LABELS, type ShortVideo } from '../api/client'
import ReelIcon from './ReelIcon.vue'

export interface SearchSuggestionItem {
  kind: 'recent' | 'tag' | 'creator' | 'video'
  label: string
  sub?: string
  query: string
  videoId?: number
  handle?: string
}

const props = defineProps<{
  open: boolean
  query: string
  videos: ShortVideo[]
  recent: string[]
}>()

const emit = defineEmits<{
  (e: 'select-query', query: string): void
  (e: 'open-video', id: number): void
  (e: 'open-channel', handle: string): void
  (e: 'remove-recent', query: string): void
  (e: 'clear-recent'): void
  (e: 'close'): void
}>()

const activeIndex = ref(-1)

const hotTags = computed<SearchSuggestionItem[]>(() => {
  const counts = new Map<string, number>()
  for (const v of props.videos) {
    for (const raw of v.tagList || []) {
      const t = raw.trim()
      if (t) counts.set(t, (counts.get(t) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tag, cnt]) => ({
      kind: 'tag',
      label: tag,
      sub: `${cnt} 支视频`,
      query: tag
    }))
})

const items = computed<SearchSuggestionItem[]>(() => {
  const q = props.query.trim().toLowerCase()
  const out: SearchSuggestionItem[] = []
  const seenKey = new Set<string>()

  if (!q) {
    for (const r of props.recent.slice(0, 5)) {
      const key = `recent:${r.toLowerCase()}`
      if (!seenKey.has(key)) {
        seenKey.add(key)
        out.push({ kind: 'recent', label: r, query: r })
      }
    }
    for (const t of hotTags.value) {
      const key = `tag:${t.label.toLowerCase()}`
      if (!seenKey.has(key)) {
        seenKey.add(key)
        out.push(t)
      }
    }
    return out.slice(0, 9)
  }

  // 1. 匹配标签
  const tagMap = new Map<string, number>()
  for (const v of props.videos) {
    for (const raw of v.tagList || []) {
      const t = raw.trim()
      if (t && t.toLowerCase().includes(q)) {
        tagMap.set(t, (tagMap.get(t) || 0) + 1)
      }
    }
  }
  for (const [tag, cnt] of Array.from(tagMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3)) {
    out.push({ kind: 'tag', label: tag, sub: `话题 · ${cnt} 支视频`, query: tag })
  }

  // 2. 匹配创作者
  const creatorSeen = new Set<string>()
  for (const v of props.videos) {
    if (!v.creatorHandle || creatorSeen.has(v.creatorHandle)) continue
    if (
      v.creatorName.toLowerCase().includes(q) ||
      v.creatorHandle.toLowerCase().includes(q)
    ) {
      creatorSeen.add(v.creatorHandle)
      out.push({
        kind: 'creator',
        label: v.creatorName,
        sub: `频道 · ${v.creatorHandle}`,
        query: v.creatorName,
        handle: v.creatorHandle
      })
      if (creatorSeen.size >= 2) break
    }
  }

  // 3. 匹配视频标题
  for (const v of props.videos) {
    if (out.length >= 8) break
    if (
      v.title.toLowerCase().includes(q) ||
      (v.description || '').toLowerCase().includes(q)
    ) {
      out.push({
        kind: 'video',
        label: v.title,
        sub: `${v.creatorName} · ${CAT_LABELS[v.category] || v.category}`,
        query: v.title,
        videoId: v.id
      })
    }
  }

  return out.slice(0, 8)
})

watch(
  () => [props.open, props.query],
  () => {
    activeIndex.value = -1
  }
)

function choose(item: SearchSuggestionItem) {
  if (item.kind === 'video' && item.videoId) {
    emit('open-video', item.videoId)
    return
  }
  if (item.kind === 'creator' && item.handle) {
    emit('open-channel', item.handle)
    return
  }
  emit('select-query', item.query)
}

function move(delta: number): boolean {
  if (!props.open || items.value.length === 0) return false
  const len = items.value.length
  activeIndex.value = activeIndex.value < 0
    ? (delta > 0 ? 0 : len - 1)
    : (activeIndex.value + delta + len) % len
  return true
}

function confirmActive(): boolean {
  if (!props.open || activeIndex.value < 0 || activeIndex.value >= items.value.length) return false
  choose(items.value[activeIndex.value])
  return true
}

defineExpose({ move, confirmActive, hasItems: computed(() => items.value.length > 0) })
</script>

<template>
  <div
    v-if="open && items.length > 0"
    class="suggest-pop"
    role="listbox"
    aria-label="搜索建议"
  >
    <div v-if="!query.trim() && recent.length > 0" class="sg-head">
      <span>最近搜索与热门话题</span>
      <button type="button" class="sg-clear" @mousedown.prevent @click="emit('clear-recent')">
        清空历史
      </button>
    </div>
    <div v-else-if="!query.trim()" class="sg-head">
      <span>热门话题</span>
    </div>

    <div
      v-for="(item, idx) in items"
      :key="`${item.kind}-${item.label}-${item.videoId || idx}`"
      role="option"
      :aria-selected="activeIndex === idx"
      :class="['sg-row', { active: activeIndex === idx }]"
      @mousedown.prevent
      @mouseenter="activeIndex = idx"
      @click="choose(item)"
    >
      <span :class="['sg-ico', item.kind]">
        <ReelIcon
          :name="
            item.kind === 'recent'
              ? 'history'
              : item.kind === 'creator'
                ? 'user'
                : item.kind === 'video'
                  ? 'play'
                  : 'search'
          "
          :size="14"
        />
      </span>
      <span class="sg-text">
        <strong class="sg-label">{{ item.label }}</strong>
        <small v-if="item.sub" class="sg-sub">{{ item.sub }}</small>
      </span>
      <span v-if="item.kind === 'creator'" class="sg-pill">频道</span>
      <span v-else-if="item.kind === 'video'" class="sg-pill video">直达</span>
      <button
        v-else-if="item.kind === 'recent'"
        type="button"
        class="sg-rm"
        aria-label="删除该条搜索记录"
        @mousedown.prevent.stop
        @click.stop="emit('remove-recent', item.query)"
      >
        <ReelIcon name="close" :size="12" />
      </button>
    </div>

    <div class="sg-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 确认 · <kbd>Esc</kbd> 关闭</span>
    </div>
  </div>
</template>

<style scoped>
.suggest-pop {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  z-index: 40;
  background: #171820;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 16px;
  padding: 6px;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.52);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sg-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px 4px;
  font-size: 11.5px;
  color: #8f919e;
  font-weight: 600;
}
.sg-clear {
  border: 0;
  background: none;
  color: #a6a7b4;
  font-size: 11.5px;
  cursor: pointer;
}
.sg-clear:hover {
  color: #ff8896;
}
.sg-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  cursor: pointer;
  color: #e4e4ec;
  transition: background-color 0.12s ease;
}
.sg-row:hover,
.sg-row.active {
  background: rgba(255, 255, 255, 0.08);
}
.sg-ico {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: #a8aab7;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.sg-ico.video {
  background: rgba(250, 64, 89, 0.16);
  color: #ff8896;
}
.sg-ico.creator {
  background: rgba(45, 212, 191, 0.15);
  color: var(--cyan);
}
.sg-text {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sg-label {
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-sub {
  font-size: 11.5px;
  color: #9395a3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-pill {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.14);
  color: var(--cyan);
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}
.sg-pill.video {
  background: rgba(250, 64, 89, 0.16);
  color: #ff99a7;
}
.sg-rm {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: #8f919e;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.sg-rm:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}
.sg-foot {
  margin-top: 2px;
  padding: 6px 10px 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 11px;
  color: #858796;
}
.sg-foot kbd {
  padding: 1px 5px;
  margin: 0 2px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #cfd0da;
  font-size: 10.5px;
}
@media (max-width: 690px) {
  .sg-foot {
    display: none;
  }
}
</style>
