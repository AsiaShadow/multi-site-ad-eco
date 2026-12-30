<script setup lang="ts">
import { onMounted } from 'vue'
import Navbar from './components/Navbar.vue'
import AuthModal from './components/AuthModal.vue'
import CartDrawer from './components/CartDrawer.vue'
import CompareDock from './components/CompareDock.vue'
import CompareModal from './components/CompareModal.vue'
import PrivacyPanel from './components/PrivacyPanel.vue'
import Icon from './components/Icon.vue'
import { openPrivacyPanel, refreshMe, session } from './stores/session'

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
          <span>运动竞速、声学音频、全画幅影像与山野露营精品集合店</span>
        </div>
        <div class="footer-links">
          <router-link to="/history">我的足迹</router-link>
          <router-link to="/favorites">我的收藏</router-link>
          <button type="button" class="foot-btn" @click="openPrivacyPanel">隐私与推荐设置</button>
        </div>
      </div>
    </footer>

    <AuthModal />
    <CartDrawer />
    <CompareDock />
    <CompareModal />
    <PrivacyPanel />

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
  padding-bottom: 36px;
}
.footer {
  margin-top: 56px;
  background: #fff;
  border-top: 1px solid var(--border);
  padding: 26px 0;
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
  letter-spacing: -0.01em;
}
.sep {
  color: var(--border-strong);
}
.footer-links {
  display: flex;
  align-items: center;
  gap: 22px;
  flex-wrap: wrap;
  font-weight: 600;
  color: var(--ink-2);
}
.footer-links a:hover, .foot-btn:hover {
  color: var(--ink);
}
.foot-btn {
  border: none;
  background: transparent;
  color: inherit;
  font-size: inherit;
  font-weight: inherit;
  cursor: pointer;
}
.toast-stack {
  position: fixed;
  right: 20px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 130;
}
.toast {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: var(--ink);
  box-shadow: var(--shadow-md);
}
.toast.success { background: var(--emerald); }
.toast.error { background: var(--accent-hover); }
</style>
