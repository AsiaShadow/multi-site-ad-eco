<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { newsApi } from '../api/client'
import NewsIcon from './NewsIcon.vue'
import { newsSession, notify, refreshMe, startLink, unlink } from '../stores/session'

const route = useRoute()
const router = useRouter()
const q = ref('')

watch(
  () => route.query.q,
  (val) => {
    q.value = typeof val === 'string' ? val : ''
  },
  { immediate: true }
)

function search() {
  router.push({ path: '/', query: q.value.trim() ? { q: q.value.trim() } : {} })
}

async function logout() {
  try {
    await newsApi.logout()
    await refreshMe()
    notify('已安全退出潮汐资讯', 'success')
  } catch (e: any) {
    notify(e.message || '退出失败', 'error')
  }
}
</script>

<template>
  <header class="header">
    <div class="edition-bar">
      <div class="container edition-inner">
        <span class="edition-date">潮汐编辑部 · 深度特稿与科技生活</span>
        <nav class="site-links" aria-label="关联站点">
          <a href="/mall/">星选商城</a>
          <a href="/news/" class="active">潮汐资讯</a>
          <a href="/reels/">光年视界</a>
          <a href="/ads/">聚量智投</a>
        </nav>
      </div>
    </div>

    <div class="masthead">
      <div class="container mast-inner">
        <router-link to="/" class="brand">
          <span class="brand-seal">潮</span>
          <div>
            <div class="brand-name">潮汐资讯</div>
            <div class="brand-en">TIDE NEWS</div>
          </div>
        </router-link>

        <form class="search-form" @submit.prevent="search">
          <NewsIcon name="search" :size="15" class="s-ico" />
          <input v-model="q" type="search" placeholder="检索深度报道、装备实测、声学与影像…" aria-label="搜索新闻" />
          <button type="submit">检索</button>
        </form>

        <div class="actions">
          <template v-if="newsSession.me.id > 0">
            <button v-if="!newsSession.me.linked" class="btn btn-sm link-btn" @click="startLink">
              <NewsIcon name="sparkles" :size="13" />
              <span>关联个性化推荐</span>
            </button>
            <button v-else class="btn btn-sm linked-btn" @click="unlink" title="点击撤回个性化授权">
              <NewsIcon name="check" :size="13" />
              <span>已关联个性化</span>
            </button>
          </template>

          <router-link to="/bookmarks" class="btn btn-outline btn-sm">
            <NewsIcon name="bookmark" :size="13" />
            <span>收藏夹</span>
          </router-link>

          <template v-if="newsSession.me.id > 0">
            <span class="user-tag">{{ newsSession.me.username }}</span>
            <button class="btn btn-outline btn-sm" @click="logout">退出</button>
          </template>
          <button v-else class="btn btn-primary btn-sm" @click="newsSession.authOpen = true">
            <NewsIcon name="user" :size="13" />
            <span>登录</span>
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.edition-bar {
  background: #141416;
  color: #a1a1aa;
  font-size: 12px;
}
.edition-inner {
  min-height: 30px;
  padding-top: 3px;
  padding-bottom: 3px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.edition-date { color: #a1a1aa; }
.site-links { display: flex; gap: 10px 18px; flex-wrap: wrap; }
.site-links a:hover, .site-links a.active { color: #fff; font-weight: 700; }

.masthead { padding: 11px 0; }
.mast-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.brand { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.brand-seal {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: var(--crimson);
  color: #fff;
  font-family: var(--serif);
  font-size: 19px;
  font-weight: 800;
  display: grid;
  place-items: center;
}
.brand-name { font-family: var(--serif); font-size: 19px; font-weight: 800; line-height: 1.1; }
.brand-en { font-size: 10px; letter-spacing: 0.14em; color: var(--ink-3); font-weight: 700; }

.search-form {
  flex: 1;
  max-width: 420px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--surface-soft);
  border-radius: 999px;
  padding: 4px 5px 4px 14px;
  border: 1px solid transparent;
  transition: border-color 0.15s, background-color 0.15s;
}
.search-form:focus-within { background: #fff; border-color: var(--ink); }
.s-ico { color: var(--ink-3); }
.search-form input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 13px;
  min-width: 0;
}
.search-form button {
  border: none;
  background: var(--ink);
  color: #fff;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.link-btn { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
.linked-btn { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
.user-tag { font-size: 13px; font-weight: 700; padding: 0 4px; }

@media (max-width: 900px) {
  .mast-inner { flex-wrap: wrap; gap: 10px; }
  .search-form { order: 3; flex-basis: 100%; max-width: none; }
}
@media (max-width: 520px) {
  .edition-date, .brand-en { display: none; }
  .actions { gap: 6px; }
}
@media(min-width:901px){
  .masthead{padding-block:16px;border-bottom:2px solid #19191c}
  .brand-name{font-size:25px;letter-spacing:2px}
  .brand-en{letter-spacing:.47em;padding-left:2px}
  .brand-seal{width:42px;height:42px;font-size:23px;border-radius:5px}
  .search-form{border-radius:6px;border:1px solid var(--border);background:#fcfcfa}
  .search-form button{background:var(--crimson);border-radius:4px}
}
.actions{min-width:0}.user-tag{max-width:10em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(max-width:520px){.actions{margin-left:auto}.user-tag{display:none}.actions .btn{font-size:12px;padding-inline:9px}}
</style>
