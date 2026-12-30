<script setup lang="ts">
import { ref, watch } from 'vue'
import { STUDIO_STATUS_LABELS, type StudioStatus } from '../api/client'
import { studioApi, type ModerationLogEntry } from '../api/studioApi'
import ReelIcon from './ReelIcon.vue'

const props = defineProps<{
  videoId: number | null
  videoTitle: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const loading = ref(false)
const error = ref('')
const logs = ref<ModerationLogEntry[]>([])

async function fetchLogs(id: number) {
  loading.value = true
  error.value = ''
  try {
    const res = await studioApi.listLogs(id)
    logs.value = Array.isArray(res.items) ? res.items : []
  } catch (e: any) {
    error.value = e.message || '加载审计日志失败'
    logs.value = []
  } finally {
    loading.value = false
  }
}

function statusLabel(st: string): string {
  return STUDIO_STATUS_LABELS[st as StudioStatus] || st
}

watch(
  () => props.videoId,
  (id) => {
    if (id && id > 0) fetchLogs(id)
  },
  { immediate: true }
)
</script>

<template>
  <div v-if="videoId" class="log-mask" @click.self="emit('close')">
    <div class="log-dialog" role="dialog" aria-modal="true" aria-label="审核流转日志">
      <header class="log-head">
        <div>
          <h3>审核与版本流转记录</h3>
          <p class="log-sub">#{{ videoId }} · {{ videoTitle }}</p>
        </div>
        <button type="button" class="close-btn" aria-label="关闭" @click="emit('close')">
          <ReelIcon name="close" :size="16" />
        </button>
      </header>

      <div class="log-body">
        <div v-if="loading" class="log-empty">正在读取审计记录…</div>
        <div v-else-if="error" class="log-empty err">{{ error }}</div>
        <div v-else-if="logs.length === 0" class="log-empty">暂无流转日志记录</div>

        <ol v-else class="timeline">
          <li v-for="entry in logs" :key="entry.id" class="tl-item">
            <span class="tl-dot"></span>
            <div class="tl-card">
              <div class="tl-top">
                <span :class="['st-badge', `st-${entry.status.toLowerCase()}`]">
                  {{ statusLabel(entry.status) }}
                </span>
                <span class="tl-ver">v{{ entry.version }}</span>
                <span class="tl-actor">{{ entry.actorName }}</span>
                <span class="tl-time">{{ entry.createdAt }}</span>
              </div>
              <p v-if="entry.note" class="tl-note">{{ entry.note }}</p>
              <p v-else class="tl-note muted">系统状态流转（无附加备注）</p>
            </div>
          </li>
        </ol>
      </div>
    </div>
  </div>
</template>

<style scoped>
.log-mask {
  position: fixed;
  inset: 0;
  background: rgba(4, 6, 10, 0.76);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 120;
}
.log-dialog {
  width: min(560px, 100%);
  max-height: 82vh;
  background: var(--panel);
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
}
.log-head {
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.log-head h3 { font-size: 16px; font-weight: 700; }
.log-sub { font-size: 12px; color: var(--text-3); margin-top: 2px; }
.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.log-body { padding: 18px 20px; overflow-y: auto; }
.log-empty { text-align: center; padding: 36px 12px; color: var(--text-3); font-size: 13.5px; }
.log-empty.err { color: #fda4af; }

.timeline {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-left: 2px solid var(--border);
  padding-left: 16px;
  margin-left: 6px;
}
.tl-item { position: relative; }
.tl-dot {
  position: absolute;
  left: -23px;
  top: 12px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--rose);
  box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.2);
}
.tl-card {
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 11px 13px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tl-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.tl-ver { font-weight: 700; color: var(--text-2); }
.tl-actor { color: #fff; font-weight: 600; }
.tl-time { margin-left: auto; color: var(--text-3); font-variant-numeric: tabular-nums; }
.tl-note { font-size: 13px; color: var(--text-2); line-height: 1.5; }
.tl-note.muted { color: var(--text-3); font-style: italic; }
</style>
