<script setup lang="ts">
import { onMounted } from 'vue'
import ReelsAuthModal from './components/ReelsAuthModal.vue'
import ReelIcon from './components/ReelIcon.vue'
import { reelsSession, refreshMe } from './stores/session'

onMounted(() => {
  refreshMe()
})
</script>

<template>
  <router-view />
  <ReelsAuthModal />
  <div class="toasts" aria-live="polite">
    <div v-for="t in reelsSession.toasts" :key="t.id" :class="['toast', t.type]">
      <ReelIcon v-if="t.type === 'success'" name="check" :size="14" />
      <ReelIcon v-else-if="t.type === 'error'" name="alert" :size="14" />
      <span>{{ t.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  right: 18px;
  bottom: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 150;
}
.toast {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 15px;
  border-radius: 10px;
  background: rgba(18, 19, 24, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}
.toast.success { background: #047857; border-color: transparent; }
.toast.error { background: #b91c1c; border-color: transparent; }
</style>
