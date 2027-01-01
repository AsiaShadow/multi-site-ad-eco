<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { momentsState, type VideoMoment } from '../stores/moments'
import ReelIcon from './ReelIcon.vue'

type MomentSortMode = 'time-asc' | 'time-desc' | 'recent'

const props = defineProps<{
  items: VideoMoment[]
  open: boolean
  currentTime: number
  duration: number
  historyPaused: boolean
  accountLabel: string
}>()

const emit = defineEmits<{
  close: []
  add: [note: string]
  update: [payload: { id: string; note: string }]
  seek: [sec: number]
  remove: [id: string]
  clear: []
  openPrivacy: []
}>()

const noteInput = ref('')
const noteEl = ref<HTMLInputElement | null>(null)
const searchQuery = ref('')
const searchEl = ref<HTMLInputElement | null>(null)
const sortMode = ref<MomentSortMode>('time-asc')

const editingId = ref('')
const editingNote = ref('')
const editInputEl = ref<HTMLInputElement | HTMLInputElement[] | null>(null)

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function itemTimestamp(item: VideoMoment): number {
  if (typeof item.createdTs === 'number' && Number.isFinite(item.createdTs)) return item.createdTs
  const prefix = item.id.split('-')[0] || ''
  const parsed = Number.parseInt(prefix, 36)
  return Number.isFinite(parsed) ? parsed : 0
}

const trimmedSearch = computed(() => searchQuery.value.trim())

const visibleItems = computed(() => {
  const q = trimmedSearch.value.toLowerCase()
  const filtered = q
    ? props.items.filter((item) => {
        const displayNote = (item.note || '学习标记点').toLowerCase()
        const stamp = formatClock(item.sec)
        return displayNote.includes(q) || stamp.includes(q)
      })
    : props.items

  const list = [...filtered]
  if (sortMode.value === 'time-desc') {
    return list.sort((a, b) => b.sec - a.sec || b.id.localeCompare(a.id))
  }
  if (sortMode.value === 'recent') {
    return list.sort((a, b) => itemTimestamp(b) - itemTimestamp(a) || b.id.localeCompare(a.id))
  }
  return list.sort((a, b) => a.sec - b.sec || a.id.localeCompare(b.id))
})

function submitAdd() {
  emit('add', noteInput.value)
  if (!momentsState.error) noteInput.value = ''
}

function clearSearch() {
  searchQuery.value = ''
  searchEl.value?.focus()
}

function onSearchEsc() {
  if (searchQuery.value) {
    searchQuery.value = ''
  } else {
    emit('close')
  }
}

async function startEdit(item: VideoMoment) {
  momentsState.error = ''
  editingId.value = item.id
  editingNote.value = item.note || ''
  await nextTick()
  const input = Array.isArray(editInputEl.value) ? editInputEl.value[0] : editInputEl.value
  input?.focus({ preventScroll: true })
  input?.select()
}

function cancelEdit() {
  editingId.value = ''
  editingNote.value = ''
  momentsState.error = ''
}

function saveEdit(id: string) {
  emit('update', { id, note: editingNote.value })
  if (!momentsState.error) {
    editingId.value = ''
    editingNote.value = ''
  }
}

function handleRemove(id: string) {
  if (editingId.value === id) cancelEdit()
  emit('remove', id)
}

function handleClear() {
  cancelEdit()
  searchQuery.value = ''
  emit('clear')
}

watch(
  () => props.open,
  async (val) => {
    if (val) {
      await nextTick()
      noteEl.value?.focus({ preventScroll: true })
    } else {
      cancelEdit()
    }
  }
)

watch(
  () => props.items,
  (list) => {
    if (editingId.value && !list.some((x) => x.id === editingId.value)) {
      editingId.value = ''
      editingNote.value = ''
    }
    if (list.length === 0 && searchQuery.value) {
      searchQuery.value = ''
    }
  }
)
</script>

<template>
  <div v-if="open" class="mm-shell" role="region" aria-label="时间点书签">
    <div class="mm-backdrop" aria-hidden="true" @click="emit('close')"></div>
    <section class="mm-card">
      <header class="mm-head">
        <div class="mm-title-wrap">
          <h3>时间点书签</h3>
          <span class="mm-count" aria-live="polite">
            <template v-if="trimmedSearch">{{ visibleItems.length }} / {{ items.length }} 条</template>
            <template v-else>{{ items.length }} 条笔记</template>
          </span>
        </div>
        <div class="mm-head-ops">
          <button
            v-if="items.length > 0"
            type="button"
            class="mm-clear-btn"
            @click="handleClear"
          >
            清空
          </button>
          <button
            type="button"
            class="mm-close-btn"
            aria-label="关闭时间点书签"
            @click="emit('close')"
          >
            <ReelIcon name="close" :size="15" />
          </button>
        </div>
      </header>

      <!-- 暂停观看历史时的明确隐私提示 -->
      <div v-if="historyPaused" class="mm-pause-notice" role="status" aria-live="polite">
        <ReelIcon name="alert" :size="15" />
        <div class="mm-pause-copy">
          <span>当前已暂停保存观看历史。时间点书签仅保存在本机浏览器，不写入服务器历史记录，可随时清空。</span>
          <button type="button" class="mm-privacy-link" @click="emit('openPrivacy')">
            隐私设置
          </button>
        </div>
      </div>

      <!-- 添加当前时间点与备注 -->
      <form class="mm-form" @submit.prevent="submitAdd">
        <div class="mm-time-row">
          <span class="mm-live-pill">
            <ReelIcon name="clock" :size="13" />
            <span>{{ formatClock(currentTime) }}</span>
            <small v-if="duration > 0">/ {{ formatClock(duration) }}</small>
          </span>
          <span class="mm-scope-hint">{{ accountLabel }} · 仅本视频</span>
        </div>
        <div class="mm-input-row">
          <input
            ref="noteEl"
            v-model="noteInput"
            type="text"
            class="input mm-note-input"
            maxlength="80"
            aria-label="时间点备注"
            placeholder="记下这一刻的要点或关键词（可选）…"
          />
          <button
            type="submit"
            data-testid="moment-add"
            class="btn btn-rose btn-sm mm-add-btn"
          >
            <ReelIcon name="plus" :size="14" />
            <span>标记此刻</span>
          </button>
        </div>
      </form>

      <p v-if="momentsState.error" class="mm-error" role="alert">{{ momentsState.error }}</p>

      <!-- 检索与排序工具条（存在书签时展示） -->
      <div v-if="items.length > 0" class="mm-toolbar" role="group" aria-label="检索与排序书签">
        <div class="mm-search-box">
          <ReelIcon name="search" :size="13" />
          <input
            ref="searchEl"
            v-model="searchQuery"
            type="search"
            data-testid="moment-search"
            class="mm-search-input"
            maxlength="40"
            aria-label="检索书签备注"
            placeholder="检索备注或时间点…"
            @keydown.esc.stop.prevent="onSearchEsc"
          />
          <button
            v-if="searchQuery"
            type="button"
            data-testid="moment-search-clear"
            class="mm-search-clear"
            aria-label="清空检索"
            @click="clearSearch"
          >
            <ReelIcon name="close" :size="11" />
          </button>
        </div>
        <select
          v-model="sortMode"
          data-testid="moment-sort"
          class="mm-sort-select"
          aria-label="书签排序方式"
        >
          <option value="time-asc">时间正序</option>
          <option value="time-desc">时间倒序</option>
          <option value="recent">最新添加</option>
        </select>
      </div>

      <!-- 书签列表 / 空态 / 检索无结果态 -->
      <div v-if="items.length === 0" class="mm-empty">
        <p>还没有标记时间点</p>
        <small>看到重点画面或讲解时点击「标记此刻」（快捷键 Shift+B），即可一键回看。</small>
      </div>

      <div v-else-if="visibleItems.length === 0" data-testid="moment-filter-empty" class="mm-empty mm-filter-empty" role="status">
        <p>没有匹配「{{ trimmedSearch }}」的书签</p>
        <small>可尝试其他关键词，或清空检索查看全部 {{ items.length }} 条时间点。</small>
        <button
          type="button"
          data-testid="moment-search-reset"
          class="btn btn-glass btn-sm mm-reset-btn"
          @click="clearSearch"
        >
          清空检索
        </button>
      </div>

      <div v-else class="mm-list">
        <article
          v-for="item in visibleItems"
          :key="item.id"
          :class="['mm-row', { current: Math.abs(currentTime - item.sec) <= 2, editing: editingId === item.id }]"
        >
          <!-- 行内编辑态 -->
          <form
            v-if="editingId === item.id"
            class="mm-edit-form"
            @submit.prevent="saveEdit(item.id)"
            @keydown.esc.stop.prevent="cancelEdit"
          >
            <div class="mm-edit-top">
              <span class="mm-stamp">{{ formatClock(item.sec) }}</span>
              <input
                ref="editInputEl"
                v-model="editingNote"
                type="text"
                data-testid="moment-edit-input"
                class="input mm-edit-input"
                maxlength="80"
                aria-label="修改书签备注"
                placeholder="输入新的要点备注（留空显示默认标签）…"
              />
            </div>
            <div class="mm-edit-acts">
              <button
                type="submit"
                data-testid="moment-edit-save"
                class="btn btn-rose btn-sm mm-edit-btn"
              >
                <ReelIcon name="check" :size="13" />
                <span>保存</span>
              </button>
              <button
                type="button"
                data-testid="moment-edit-cancel"
                class="btn btn-glass btn-sm mm-edit-btn"
                @click="cancelEdit"
              >
                取消
              </button>
            </div>
          </form>

          <!-- 常规浏览态 -->
          <template v-else>
            <button
              type="button"
              data-testid="moment-seek"
              class="mm-seek-btn"
              :aria-label="`跳转到 ${formatClock(item.sec)}${item.note ? '：' + item.note : ''}`"
              @click="emit('seek', item.sec)"
            >
              <span class="mm-stamp">{{ formatClock(item.sec) }}</span>
              <span class="mm-body">
                <strong class="mm-note">{{ item.note || '学习标记点' }}</strong>
                <small class="mm-meta">点击回看 · 记录于 {{ item.createdAt }}</small>
              </span>
            </button>

            <div class="mm-row-ops">
              <button
                type="button"
                data-testid="moment-edit"
                class="mm-op-btn"
                title="编辑备注"
                :aria-label="`编辑 ${formatClock(item.sec)} 书签备注`"
                @click="startEdit(item)"
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
              <button
                type="button"
                data-testid="moment-remove"
                class="mm-del-btn"
                title="移除该时间点书签"
                :aria-label="`移除 ${formatClock(item.sec)} 书签`"
                @click="handleRemove(item.id)"
              >
                <ReelIcon name="close" :size="14" />
              </button>
            </div>
          </template>
        </article>
      </div>

      <footer class="mm-foot">
        <small>本机按账号与视频隔离保存 · 快捷键 B 开关面板，Shift+B 快速标记</small>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.mm-shell {
  width: 100%;
  min-width: 0;
}
.mm-backdrop {
  display: none;
}
.mm-card {
  background: #161820;
  border: 1px solid rgba(45, 212, 191, 0.3);
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.34);
}
.mm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  background: rgba(45, 212, 191, 0.05);
}
.mm-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.mm-title-wrap h3 {
  font-size: 14.5px;
  font-weight: 700;
  color: #fff;
}
.mm-count {
  font-size: 12px;
  color: #5eead4;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.mm-head-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.mm-clear-btn {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.mm-clear-btn:hover {
  color: #fff;
  border-color: rgba(250, 64, 89, 0.45);
  background: rgba(250, 64, 89, 0.14);
}
.mm-close-btn {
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
.mm-close-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.mm-pause-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin: 10px 12px 0;
  border-radius: 10px;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.36);
  color: #fde68a;
  font-size: 12px;
  line-height: 1.5;
}
.mm-pause-notice :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.mm-pause-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.mm-privacy-link {
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid rgba(253, 230, 138, 0.45);
  background: rgba(245, 158, 11, 0.16);
  color: #fffbeb;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.mm-privacy-link:hover {
  background: rgba(245, 158, 11, 0.3);
}

.mm-form {
  padding: 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.mm-time-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.mm-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.14);
  border: 1px solid rgba(45, 212, 191, 0.34);
  color: #5eead4;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.mm-live-pill small {
  color: rgba(228, 230, 237, 0.72);
  font-weight: 500;
}
.mm-scope-hint {
  font-size: 11.5px;
  color: var(--text-3);
}
.mm-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.mm-note-input {
  flex: 1;
  min-width: 0;
  padding: 8px 11px;
  font-size: 16px;
}
.mm-add-btn {
  flex-shrink: 0;
  height: 36px;
  padding: 0 12px;
}
.mm-error {
  color: #ffc0b2;
  background: rgba(244, 63, 94, 0.12);
  border-bottom: 1px solid rgba(244, 63, 94, 0.25);
  padding: 8px 14px;
  font-size: 12.5px;
  line-height: 1.45;
}

/* Search & Sort Toolbar */
.mm-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.02);
}
.mm-search-box {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #0d0f15;
  color: var(--text-3);
}
.mm-search-box:focus-within {
  border-color: rgba(45, 212, 191, 0.55);
  color: #5eead4;
}
.mm-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 12.5px;
  outline: none;
}
.mm-search-input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.mm-search-clear {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: #e4e4ec;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.mm-search-clear:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}
.mm-sort-select {
  height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #0d0f15;
  color: #e4e4ec;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.mm-empty {
  padding: 20px 14px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.mm-empty p {
  font-size: 13.5px;
  font-weight: 600;
  color: #e4e4ec;
}
.mm-empty small {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-3);
}
.mm-reset-btn {
  margin-top: 4px;
}

.mm-list {
  max-height: 290px;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  scrollbar-width: thin;
}
.mm-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid transparent;
  min-width: 0;
  transition: background-color 0.15s, border-color 0.15s;
}
.mm-row:hover {
  background: rgba(255, 255, 255, 0.055);
}
.mm-row.current {
  background: rgba(45, 212, 191, 0.1);
  border-color: rgba(45, 212, 191, 0.34);
}
.mm-row.editing {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(45, 212, 191, 0.45);
}
.mm-seek-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  padding: 2px 0;
}
.mm-stamp {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(45, 212, 191, 0.16);
  border: 1px solid rgba(45, 212, 191, 0.36);
  color: #5eead4;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}
.mm-seek-btn:hover .mm-stamp {
  background: rgba(45, 212, 191, 0.28);
  color: #fff;
}
.mm-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.mm-note {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.42;
  color: #f4f4f6;
  overflow-wrap: anywhere;
}
.mm-meta {
  font-size: 11px;
  color: var(--text-3);
}
.mm-row-ops {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.mm-op-btn,
.mm-del-btn {
  flex-shrink: 0;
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
.mm-op-btn:hover {
  background: rgba(45, 212, 191, 0.18);
  border-color: rgba(45, 212, 191, 0.45);
  color: #99f6e4;
}
.mm-del-btn:hover {
  background: rgba(250, 64, 89, 0.2);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}

/* Inline Edit Form */
.mm-edit-form {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.mm-edit-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.mm-edit-input {
  flex: 1;
  min-width: 0;
  padding: 6px 10px;
  font-size: 14px;
}
.mm-edit-acts {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.mm-edit-btn {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
}

.mm-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--border);
  text-align: center;
}
.mm-foot small {
  font-size: 11px;
  color: var(--text-3);
}

.mm-seek-btn:focus-visible,
.mm-op-btn:focus-visible,
.mm-del-btn:focus-visible,
.mm-clear-btn:focus-visible,
.mm-close-btn:focus-visible,
.mm-privacy-link:focus-visible,
.mm-sort-select:focus-visible,
.mm-search-clear:focus-visible {
  outline: 2px solid #5eead4;
  outline-offset: 2px;
}

/* Tablet & Mobile (<= 1080px): clean floating bottom sheet above 58px mobile nav */
@media (max-width: 1080px) {
  .mm-shell {
    position: fixed;
    inset: 0;
    z-index: 96;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 14px 12px 74px;
  }
  .mm-backdrop {
    display: block;
    position: absolute;
    inset: 0;
    background: rgba(6, 7, 11, 0.62);
    backdrop-filter: blur(4px);
  }
  .mm-card {
    position: relative;
    z-index: 1;
    width: min(560px, 100%);
    max-height: min(72dvh, 540px);
    box-shadow: 0 20px 54px rgba(0, 0, 0, 0.68);
  }
  .mm-list {
    max-height: none;
    flex: 1;
    min-height: 0;
  }
}

@media (max-width: 460px) {
  .mm-shell {
    padding: 10px 10px 68px;
  }
  .mm-input-row {
    flex-direction: column;
    align-items: stretch;
  }
  .mm-add-btn {
    width: 100%;
    height: 38px;
  }
  .mm-toolbar {
    flex-wrap: wrap;
    gap: 6px;
  }
  .mm-search-box {
    flex-basis: 100%;
    height: 36px;
  }
  .mm-search-input,
  .mm-edit-input {
    font-size: 16px;
  }
  .mm-sort-select {
    width: 100%;
    height: 34px;
  }
  .mm-op-btn,
  .mm-del-btn {
    width: 32px;
    height: 32px;
  }
  .mm-edit-acts .mm-edit-btn {
    flex: 1;
    height: 34px;
  }
}
:global(body:has(.mm-shell) .toasts){top:14px;bottom:auto;pointer-events:none}
</style>
