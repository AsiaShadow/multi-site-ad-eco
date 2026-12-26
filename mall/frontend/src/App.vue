<script setup lang="ts">
import { onMounted } from 'vue'
import Navbar from './components/Navbar.vue'
import AuthModal from './components/AuthModal.vue'
import CartDrawer from './components/CartDrawer.vue'
import Icon from './components/Icon.vue'
import { refreshMe, session } from './stores/session'

onMounted(() => {
  refreshMe()
})
</script>

<template>
  <div class="app-shell">
    <Navbar />
    <main class="main-area">
      <router-view />
    </main>

    <footer class="footer">
      <div class="container footer-inner">
        <div class="footer-brand">
          <strong>星选商城 StarMall</strong>
          <span class="sep">·</span>
          <span>运动竞速、声学音频、全画幅影像与山野露营严选集合店</span>
        </div>
        <div class="footer-links">
          <a href="/news/">潮汐资讯</a>
          <a href="/reels/">光年视界</a>
          <a href="/ads/">聚量智投</a>
        </div>
      </div>
    </footer>

    <AuthModal />
    <CartDrawer />

    <div v-if="session.lastBehaviorNote" class="behavior-pill" role="status">
      <span class="dot"></span>
      <span class="bp-text">{{ session.lastBehaviorNote }}</span>
      <button class="bp-close" aria-label="关闭提示" @click="session.lastBehaviorNote = ''">
        <Icon name="close" :size="12" />
      </button>
    </div>

    <div class="toast-stack" aria-live="polite">
      <div v-for="t in session.toasts" :key="t.id" :class="['toast', t.type]">
        <Icon v-if="t.type === 'success'" name="check" :size="15" />
        <Icon v-else-if="t.type === 'error'" name="alert" :size="15" />
        <span>{{ t.text }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.main-area {
  flex: 1;
}
.footer {
  margin-top: 64px;
  background: #fff;
  border-top: 1px solid var(--border);
  padding: 24px 0;
  font-size: 13px;
  color: var(--ink-2);
}
.footer-inner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.footer-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.footer-brand strong {
  color: var(--ink);
}
.sep {
  color: var(--border-strong);
}
.footer-links {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  font-weight: 600;
  color: var(--ink-2);
}
.footer-links a:hover {
  color: var(--ink);
}
.behavior-pill {
  position: fixed;
  left: 16px;
  bottom: 16px;
  max-width: calc(100vw - 32px);
  background: rgba(17, 19, 21, 0.92);
  color: #f8fafc;
  padding: 8px 10px 8px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 8px;
  box-shadow: var(--shadow-md);
  z-index: 50;
}
.bp-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bp-close {
  border: none;
  background: rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.bp-close:hover {
  background: rgba(255, 255, 255, 0.26);
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #10b981;
  flex-shrink: 0;
}
.toast-stack {
  position: fixed;
  right: 20px;
  bottom: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 120;
}
.toast {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 15px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: var(--ink);
  box-shadow: var(--shadow-md);
}
.toast.success {
  background: #047857;
}
.toast.error {
  background: #b91c1c;
}
</style>
