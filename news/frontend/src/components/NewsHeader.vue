<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { newsApi } from '../api/client'
import NewsIcon from './NewsIcon.vue'
import { newsSession, notify, openPrivacyPanel, refreshMe } from '../stores/session'

const route = useRoute()
const router = useRouter()
const links=[['all','首页'],['sports','运动'],['audio','声学'],['camera','影像'],['outdoor','户外'],['following','我的关注']]
const q = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const menuOpen = ref(false)
const menuRef = ref<HTMLElement | null>(null)

function onDocClick(e: MouseEvent) {
  if (menuOpen.value && menuRef.value && !menuRef.value.contains(e.target as Node)) {
    menuOpen.value = false
  }
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

watch(
  () => route.query.q,
  (val) => {
    q.value = typeof val === 'string' ? val : ''
  },
  { immediate: true }
)

watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false
  }
)

function search() {
  router.push({ path: '/', query: q.value.trim() ? { q: q.value.trim() } : {} })
}

function clearSearch() {
  q.value = ''
  searchInput.value?.focus()
  if (route.path === '/' && route.query.q) {
    router.push({ path: '/' })
  }
}

function handlePrivacy() {
  menuOpen.value = false
  openPrivacyPanel()
}

async function logout() {
  try {
    await newsApi.logout()
    await refreshMe()
    menuOpen.value = false
    notify('已安全退出潮汐资讯', 'success')
  } catch (e: any) {
    notify(e.message || '退出失败', 'error')
  }
}
</script>

<template>
  <header class="header">
    <div class="masthead">
      <div class="container mast-inner">
        <router-link to="/" class="brand">
          <svg width="43" height="40" viewBox="0 0 48 40" aria-hidden="true"><path fill="#e5332d" d="M1 30Q20 -7 45 6Q25 6 20 20Q15 31 1 30M7 35Q21 32 25 21Q31 7 47 11Q36 13 33 24Q28 39 7 35"/><circle cx="9" cy="9" r="5" fill="#e5332d"/></svg>
          <div>
            <div class="brand-name">潮汐资讯</div>
            <div class="brand-en">TIDE NEWS</div>
          </div>
        </router-link>

        <nav aria-label="频道"><router-link v-for="[key,label] in links" :key="key" :to="key==='all'?'/':'/?channel='+key" :class="{active:route.name==='home'&&!route.query.q&&!route.query.topic&&(route.query.channel||'all')===key}">{{label}}</router-link></nav>
        <form class="search-form" @submit.prevent="search">
          <NewsIcon name="search" :size="15" class="s-ico" />
          <input
            ref="searchInput"
            v-model="q"
            type="search"
            placeholder="搜索报道、作者或话题"
            aria-label="搜索新闻"
            @keydown.esc="clearSearch"
          />
          <button
            v-if="q || route.query.q"
            type="button"
            class="search-clear"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            <NewsIcon name="close" :size="12" />
          </button>
          <button type="submit">搜索</button>
        </form>

        <div class="actions">
          <router-link to="/contribute" aria-label="投稿创作" class="btn btn-outline btn-sm">
            <NewsIcon name="edit" :size="13" />
            <span class="hide-sm">投稿</span>
          </router-link>

          <router-link to="/history" aria-label="阅读历史" class="btn btn-outline btn-sm">
            <NewsIcon name="clock" :size="13" />
            <span class="hide-sm">阅读历史</span>
          </router-link>

          <router-link to="/bookmarks" aria-label="收藏夹" class="btn btn-outline btn-sm">
            <NewsIcon name="bookmark" :size="13" />
            <span class="hide-sm">收藏夹</span>
          </router-link>

          <template v-if="newsSession.me.id > 0">
            <div ref="menuRef" class="user-menu">
              <button class="user-chip" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
                <span class="avatar">{{ newsSession.me.username.slice(0, 1).toUpperCase() }}</span>
                <span class="hide-sm">{{ newsSession.me.username }}</span>
              </button>
              <div v-if="menuOpen" class="dropdown card">
                <div class="dd-head">
                  <strong>{{ newsSession.me.username }}</strong>
                  <span class="dd-role">{{newsSession.me.role==='EDITOR'?'编辑':'读者'}}</span>
                </div>
                <router-link to="/contribute" class="dd-item" @click="menuOpen = false">
                  <NewsIcon name="edit" :size="14" /> 投稿工作台
                </router-link>
                <router-link v-if="newsSession.me.role==='EDITOR'" to="/editor" class="dd-item" @click="menuOpen = false">
                  <NewsIcon name="shield" :size="14" /> 稿件管理
                </router-link>
                <router-link to="/history" class="dd-item" @click="menuOpen = false">
                  <NewsIcon name="clock" :size="14" /> 阅读历史
                </router-link>
                <router-link to="/bookmarks" class="dd-item" @click="menuOpen = false">
                  <NewsIcon name="bookmark" :size="14" /> 我的收藏夹
                </router-link>
                <button type="button" class="dd-item" @click="handlePrivacy">
                  <NewsIcon name="shield" :size="14" /> 隐私与推荐设置
                </button>
                <hr class="dd-sep" />
                <button type="button" class="dd-item danger" @click="logout">退出登录</button>
              </div>
            </div>
          </template>
          <template v-else>
            <button type="button" class="btn btn-outline btn-sm" @click="handlePrivacy" aria-label="隐私与推荐设置" title="隐私与推荐设置">
              <NewsIcon name="shield" :size="13" />
              <span class="hide-sm">隐私</span>
            </button>
            <button type="button" class="btn btn-primary btn-sm" @click="newsSession.authOpen = true">
              <NewsIcon name="user" :size="13" />
              <span>登录</span>
            </button>
          </template>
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
.masthead { padding: 12px 0; }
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
.brand-en { font-size: 10px; letter-spacing: 0.12em; color: var(--ink-3); font-weight: 700; }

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
.search-form input { flex: 1; border: none; background: transparent; outline: none; font-size: 13px; min-width: 0; }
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
.user-menu { position: relative; }
.user-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 3px 11px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--ink);
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
}
.dropdown {
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  width: 210px;
  padding: 8px;
  box-shadow: var(--shadow-md);
  z-index: 60;
}
.dd-head { padding: 7px 10px; display: flex; justify-content: space-between; align-items: center; }
.dd-role { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--surface-soft); color: var(--ink-2); }
.dd-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 9px 10px;
  border: none;
  background: transparent;
  border-radius: 8px;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}
.dd-item:hover { background: var(--surface-soft); }
.dd-item.danger { color: var(--crimson); }
.dd-sep { border: none; border-top: 1px solid var(--border); margin: 6px 0; }

@media (max-width: 900px) {
  .mast-inner { flex-wrap: wrap; gap: 10px; }
  .search-form { order: 3; flex-basis: 100%; max-width: none; }
}
@media (max-width: 560px) {
  .brand-en, .hide-sm { display: none; }
  .actions { gap: 6px; }
}

.header{border:0;background:white;box-shadow:0 1px 0 #1719231c}.masthead{padding:0}
.mast-inner{min-height:78px;gap:24px}
.brand{gap:6px}.brand-name{font-size:23px;letter-spacing:1px;font-weight:900;font-family:var(--font)}
.brand-en{font:800 10px/1.3 Arial;color:#d32b26;letter-spacing:3.6px;margin-top:4px}
nav{display:flex;gap:clamp(15px,1.85vw,32px);font-size:16px;font-weight:600;white-space:nowrap}
nav a{padding:26px 0;position:relative}nav a:hover,nav .active{color:var(--crimson)}
nav .active:after{content:'';position:absolute;bottom:0;height:3px;background:var(--crimson);left:0;right:0}
.actions{flex-wrap:nowrap;gap:12px;white-space:nowrap}.actions .btn-outline{border:0;padding:8px 3px;color:#454951;font-size:14px}
.actions .btn-primary{background:var(--crimson);font-size:14px;padding:8px 16px}
.actions :deep(svg){width:17px;height:17px}
.search-form{background:#f3f5f7;max-width:300px;min-width:160px;gap:5px;padding:5px 10px 5px 13px;height:39px}
.search-form input{font-size:14px;width:0}.search-form input::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none;display:none}.search-form button{font-size:13px;background:none;padding:4px;color:var(--ink)}.search-form .search-clear{width:20px;height:20px;padding:0;border-radius:50%;background:rgba(23,25,35,0.08);color:var(--ink-2);display:grid;place-items:center;flex-shrink:0}.search-form .search-clear:hover{background:rgba(23,25,35,0.16);color:var(--ink)}
@media(max-width:1160px){.actions .hide-sm{display:none}.mast-inner{gap:16px}}
@media(max-width:980px){.mast-inner{display:flex;flex-wrap:wrap;gap:8px 12px;padding-top:12px}.masthead .mast-inner nav{order:4;width:100%;justify-content:space-between;gap:13px;overflow-x:auto;scrollbar-width:none}nav a{padding:9px 0 12px}.search-form{order:1;flex-basis:auto;max-width:unset;width:auto}.actions{order:2}}
@media(max-width:610px){.header{position:relative}.mast-inner{gap:9px}.search-form{order:3;flex-basis:100%;height:36px}.brand-name{font-size:19px}.brand svg{width:32px}.brand-en{display:block;font-size:9px;letter-spacing:2.6px;margin-top:2px}.actions{gap:7px}.actions .btn-primary{font-size:12px;padding:7px 10px}.masthead .mast-inner nav{font-size:15px;gap:16px}nav a{padding:6px 0 11px}}
</style>
