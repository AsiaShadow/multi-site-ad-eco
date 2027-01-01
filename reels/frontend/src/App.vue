<script setup lang="ts">
import { onMounted } from 'vue'
import ReelsShell from './components/ReelsShell.vue'
import ReelsAuthModal from './components/ReelsAuthModal.vue'
import PrivacyPanel from './components/PrivacyPanel.vue'
import ReelIcon from './components/ReelIcon.vue'
import { reelsSession, refreshMe } from './stores/session'

onMounted(() => {
  refreshMe()
})
</script>

<template>
  <ReelsShell>
    <router-view />
  </ReelsShell>
  <ReelsAuthModal />
  <PrivacyPanel />
  <div class="toasts" aria-live="polite">
    <div v-for="t in reelsSession.toasts" :key="t.id" :class="['toast', t.type]">
      <ReelIcon v-if="t.type === 'success'" name="check" :size="14" />
      <ReelIcon v-else-if="t.type === 'error'" name="alert" :size="14" />
      <span>{{ t.text }}</span>
      <button v-if="t.action" type="button" class="toast-act" @click="t.action.onClick">
        {{ t.action.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  right: 18px;
  bottom: 72px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 150;
}
.toast {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 15px;
  border-radius: 10px;
  background: rgba(17, 19, 25, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
}
.toast.success { background: #047857; border-color: transparent; }
.toast.error { background: #b91c1c; border-color: transparent; }
.toast-act {
  margin-left: 6px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.toast-act:hover { background: rgba(255, 255, 255, 0.25); }
@media (min-width: 901px) {
  .toasts { bottom: 20px; }
}
.toast:not(:has(.toast-act)){pointer-events:none}
:global(body:has(.pq-shell) .toasts){top:calc(env(safe-area-inset-top) + 14px);bottom:auto;right:auto;left:50%;transform:translateX(-50%);width:max-content;max-width:92vw;pointer-events:none}
:global(body:has(.pq-shell) .toasts .toast:not(:last-child):not(:has(.toast-act))){display:none}
.toast-act{pointer-events:auto}
</style>
