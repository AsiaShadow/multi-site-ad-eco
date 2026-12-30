<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  text: string
  duration?: number
}>()

const emit = defineEmits<{
  (e: 'seek', seconds: number): void
}>()

interface TextSegment {
  kind: 'text' | 'time'
  raw: string
  seconds?: number
}

const TIMESTAMP_RE = /\b(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\b/g

const segments = computed<TextSegment[]>(() => {
  const input = String(props.text || '')
  const maxSec = props.duration && props.duration > 0 ? Math.ceil(props.duration) : 36000
  const out: TextSegment[] = []
  let lastIdx = 0
  let match: RegExpExecArray | null

  TIMESTAMP_RE.lastIndex = 0
  while ((match = TIMESTAMP_RE.exec(input)) !== null) {
    const start = match.index
    if (start > lastIdx) {
      out.push({ kind: 'text', raw: input.slice(lastIdx, start) })
    }
    const raw = match[0]
    const p1 = Number(match[1])
    const p2 = Number(match[2])
    const p3 = match[3] !== undefined ? Number(match[3]) : null
    const seconds = p3 !== null ? p1 * 3600 + p2 * 60 + p3 : p1 * 60 + p2
    if (seconds >= 0 && seconds <= maxSec) {
      out.push({ kind: 'time', raw, seconds })
    } else {
      out.push({ kind: 'text', raw })
    }
    lastIdx = start + raw.length
  }
  if (lastIdx < input.length) {
    out.push({ kind: 'text', raw: input.slice(lastIdx) })
  }
  return out
})
</script>

<template>
  <span class="cmt-rich">
    <template v-for="(seg, i) in segments" :key="i">
      <button
        v-if="seg.kind === 'time' && seg.seconds !== undefined"
        type="button"
        class="ts-jump"
        :title="`跳转到 ${seg.raw}`"
        @click="emit('seek', seg.seconds)"
      >
        {{ seg.raw }}
      </button>
      <template v-else>{{ seg.raw }}</template>
    </template>
  </span>
</template>

<style scoped>
.cmt-rich {
  word-break: break-word;
}
.ts-jump {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  margin: 0 2px;
  border: 1px solid rgba(45, 212, 191, 0.36);
  border-radius: 6px;
  background: rgba(45, 212, 191, 0.14);
  color: #5eead4;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
  cursor: pointer;
  vertical-align: baseline;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
.ts-jump:hover {
  background: rgba(45, 212, 191, 0.26);
  border-color: rgba(45, 212, 191, 0.65);
  color: #ffffff;
}
</style>
