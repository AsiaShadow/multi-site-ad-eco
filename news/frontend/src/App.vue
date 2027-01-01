<script setup lang="ts">
import { onMounted } from 'vue'
import NewsHeader from './components/NewsHeader.vue'
import NewsAuthModal from './components/NewsAuthModal.vue'
import PrivacyPanel from './components/PrivacyPanel.vue'
import NewsIcon from './components/NewsIcon.vue'
import { newsSession, openPrivacyPanel, refreshMe } from './stores/session'

onMounted(() => {
  refreshMe()
})
</script>

<template>
  <div class="shell">
    <NewsHeader />
    <main class="main">
      <router-view />
    </main>
    <footer class="foot">
      <div class="container foot-inner">
        <span><strong>潮汐资讯 TideNews</strong> · 深度评测、产业观察与生活志</span>
        <div class="links">
          <router-link to="/contribute">投稿工作台</router-link>
          <router-link to="/history">阅读历史</router-link>
          <router-link to="/bookmarks">我的收藏</router-link>
          <button type="button" class="foot-btn" @click="openPrivacyPanel">隐私与推荐设置</button>
        </div>
      </div>
    </footer>
    <NewsAuthModal />
    <PrivacyPanel />
    <div class="toasts" aria-live="polite">
      <div v-for="t in newsSession.toasts" :key="t.id" :class="['toast', t.type]">
        <NewsIcon v-if="t.type === 'success'" name="check" :size="14" />
        <NewsIcon v-else-if="t.type === 'error'" name="alert" :size="14" />
        <span>{{ t.text }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.shell { min-height: 100vh; display: flex; flex-direction: column; }
.main { flex: 1; }
.foot { margin-top: 56px; background: #fff; border-top: 1px solid var(--border); padding: 24px 0; font-size: 12.5px; color: var(--ink-2); }
.foot-inner { display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; }
.links { display: flex; align-items: center; gap: 18px; font-weight: 600; color: var(--ink-2); }
.links a:hover, .foot-btn:hover { color: var(--ink); }
.foot-btn { border: none; background: transparent; color: inherit; font-size: inherit; font-weight: inherit; cursor: pointer; }
.toasts { position: fixed; right: 20px; bottom: 20px; display: flex; flex-direction: column; gap: 8px; z-index: 120; }
.toast {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 15px;
  border-radius: 10px;
  background: var(--ink);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: var(--shadow-md);
}
.toast.success { background: #047857; }
.toast.error { background: #b91c1c; }
</style>
