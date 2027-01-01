<script lang="ts">
export type SleepTimerMode = 'off' | 'end' | 'timer'
export type SleepTimerChoice = 'off' | 'end' | 5 | 15 | 30 | 60
</script>

<script setup lang="ts">
import { computed } from 'vue'
import ReelIcon from './ReelIcon.vue'

const props = defineProps<{
  mode: SleepTimerMode
  remainingSec: number
  selectedMinutes: number
  open: boolean
}>()

const emit = defineEmits<{
  toggle: []
  select: [choice: SleepTimerChoice]
}>()

const options: Array<{ choice: SleepTimerChoice; label: string; hint?: string }> = [
  { choice: 'off', label: '关闭定时' },
  { choice: 'end', label: '播完本集停止' },
  { choice: 5, label: '5 分钟' },
  { choice: 15, label: '15 分钟' },
  { choice: 30, label: '30 分钟' },
  { choice: 60, label: '60 分钟' }
]

const active = computed(() => props.mode !== 'off')

const badgeText = computed(() => {
  if (props.mode === 'end') return '本集'
  if (props.mode === 'timer') {
    const s = Math.max(0, Math.floor(props.remainingSec))
    const m = Math.floor(s / 60)
    const r = s % 60
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  }
  return ''
})

function isSelected(choice: SleepTimerChoice): boolean {
  if (choice === 'off') return props.mode === 'off'
  if (choice === 'end') return props.mode === 'end'
  return props.mode === 'timer' && props.selectedMinutes === choice
}
</script>

<template>
  <div class="sleep-picker">
    <button
      type="button"
      :class="['sleep-trigger', { active }]"
      :aria-expanded="open"
      aria-haspopup="menu"
      :aria-label="active ? `睡眠定时：${mode === 'end' ? '播完本集停止' : '剩余 ' + badgeText}` : '睡眠定时停止'"
      title="睡眠定时停止 (Z)"
      @click.stop="emit('toggle')"
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" />
      </svg>
      <span v-if="badgeText" class="sleep-badge">{{ badgeText }}</span>
    </button>

    <div v-if="open" class="sleep-menu" role="menu" aria-label="睡眠定时停止">
      <div class="sleep-menu-head">
        <span>睡眠定时停止</span>
        <span v-if="mode === 'timer'" class="sleep-live">{{ badgeText }}</span>
      </div>
      <button
        v-for="opt in options"
        :key="String(opt.choice)"
        type="button"
        role="menuitemradio"
        :aria-checked="isSelected(opt.choice)"
        :class="['sl-opt', { active: isSelected(opt.choice) }]"
        @click="emit('select', opt.choice)"
      >
        <span>{{ opt.label }}</span>
        <ReelIcon v-if="isSelected(opt.choice)" name="check" :size="13" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.sleep-picker {
  position: relative;
}
.sleep-trigger {
  height: 30px;
  min-width: 30px;
  padding: 0 7px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.sleep-trigger:hover {
  background: rgba(255, 255, 255, 0.12);
}
.sleep-trigger:focus-visible,
.sl-opt:focus-visible {
  outline: 2px solid #ff8896;
  outline-offset: 2px;
}
.sleep-trigger.active {
  background: rgba(250, 64, 89, 0.2);
  border-color: rgba(250, 64, 89, 0.45);
  color: #ffd5dc;
}
.sleep-badge {
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.sleep-menu {
  position: absolute;
  right: 0;
  bottom: 38px;
  min-width: 158px;
  padding: 6px;
  border-radius: 11px;
  background: rgba(18, 19, 25, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.54);
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 14;
}
.sleep-menu-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 6px;
  margin-bottom: 2px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 11.5px;
  font-weight: 700;
  color: #a6a7b4;
}
.sleep-live {
  color: #ff8896;
  font-variant-numeric: tabular-nums;
}
.sl-opt {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: #d4d4dc;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.sl-opt:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.sl-opt.active {
  color: #ff8896;
  background: rgba(250, 64, 89, 0.16);
}
@media (max-width: 640px) {
  .sleep-trigger {
    height: 34px;
    min-width: 34px;
    padding: 0 6px;
  }
}
@media (max-width: 460px) {
  .sleep-trigger {
    height: 30px;
    min-width: 30px;
    padding: 0 5px;
    gap: 3px;
  }
  .sleep-badge {
    font-size: 10px;
  }
  .sleep-menu {
    right: -32px;
  }
}
</style>
