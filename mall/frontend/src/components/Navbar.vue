<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import Icon from './Icon.vue'
import { compareStore, openComparePanel } from '../stores/compare'
import { notify, openPrivacyPanel, refreshMe, session } from '../stores/session'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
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
  (q) => {
    keyword.value = typeof q === 'string' ? q : ''
  },
  { immediate: true }
)

watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false
  }
)

function doSearch() {
  router.push({ path: '/', query: { ...(route.path==='/'?route.query:{}),q:keyword.value.trim()||undefined } })
}

function clearSearch() {
  keyword.value = ''
  searchInput.value?.focus()
  if (route.path === '/' && route.query.q) {
    router.push({ path: '/',query:{...route.query,q:undefined} })
  }
}

function handleOpenPrivacy() {
  menuOpen.value = false
  openPrivacyPanel()
}

async function handleLogout() {
  try {
    await api.logout()
    await refreshMe()
    menuOpen.value = false
    notify('已安全退出登录', 'success')
  } catch (e: any) {
    notify(e.message || '退出失败', 'error')
  }
}
</script>

<template>
  <header class="nav-wrap">
    <div class="nav-main">
      <div class="container nav-inner">
        <router-link to="/" class="brand">
          <span class="brand-mark">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3 20 8v8l-8 5-8-5V8l8-5Z" stroke="currentColor" stroke-width="2" />
              <path d="M12 12 20 8M12 12v9M12 12 4 8" stroke="currentColor" stroke-width="1.6" opacity="0.7" />
            </svg>
          </span>
          <div>
            <div class="brand-name">星选商城</div>
            <div class="brand-sub">STARMALL CURATED</div>
          </div>
        </router-link>

        <form class="search-box" @submit.prevent="doSearch">
          <Icon name="search" :size="16" class="search-ico" />
          <input
            ref="searchInput"
            v-model="keyword"
            class="search-input"
            type="search"
            placeholder="搜索碳板跑鞋、QuietMax 耳机、全画幅微单、高山帐篷…"
            aria-label="搜索商品"
          />
          <button
            v-if="keyword"
            type="button"
            class="search-clear"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            <Icon name="close" :size="13" />
          </button>
          <button type="submit" class="search-btn">搜索</button>
        </form>

        <div class="nav-actions">
          <router-link v-if="session.me.role === 'MERCHANT'" to="/merchant" class="btn btn-sm btn-accent">
            <Icon name="store" :size="14" />
            <span>商家中心</span>
          </router-link>

          <button
            v-if="compareStore.seeds.length > 0"
            type="button"
            class="icon-btn compare-nav-btn"
            aria-label="商品对比"
            title="打开商品对比面板"
            @click="openComparePanel"
          >
            <Icon name="compare" :size="15" />
            <span class="hide-sm">对比</span>
            <span class="count-dot dark num">{{ compareStore.seeds.length }}</span>
          </button>

          <router-link to="/history" class="icon-btn" aria-label="浏览足迹" title="我的足迹">
            <Icon name="clock" :size="15" />
            <span class="hide-sm">足迹</span>
          </router-link>

          <router-link to="/favorites" class="icon-btn" aria-label="我的收藏" title="我的收藏">
            <Icon name="heart" :size="15" />
            <span class="hide-sm">收藏</span>
          </router-link>

          <button type="button" class="icon-btn" aria-label="购物袋" title="购物袋" @click="session.cartOpen = true">
            <Icon name="bag" :size="15" />
            <span class="hide-sm">购物袋</span>
            <span v-if="session.cart.totalCount > 0" class="count-dot num">{{ session.cart.totalCount }}</span>
          </button>

          <template v-if="session.me.id > 0">
            <div ref="menuRef" class="user-menu">
              <button type="button" class="user-chip" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
                <span class="avatar">{{ session.me.username.slice(0, 1).toUpperCase() }}</span>
                <span class="hide-sm">{{ session.me.username }}</span>
              </button>
              <div v-if="menuOpen" class="dropdown card">
                <div class="dd-head">
                  <strong>{{ session.me.username }}</strong>
                  <span class="dd-role">{{ session.me.role === 'MERCHANT' ? '认证商家' : '严选会员' }}</span>
                </div>
                <router-link v-if="session.me.role === 'MERCHANT'" to="/merchant" class="dd-item" @click="menuOpen = false">
                  <Icon name="store" :size="14" /> 商家商品与推广中心
                </router-link>
                <router-link to="/history" class="dd-item" @click="menuOpen = false">
                  <Icon name="clock" :size="14" /> 我的浏览足迹
                </router-link>
                <router-link to="/favorites" class="dd-item" @click="menuOpen = false">
                  <Icon name="heart" :size="14" /> 我的收藏夹
                </router-link>
                <button type="button" class="dd-item" @click="handleOpenPrivacy">
                  <Icon name="shield" :size="14" /> 隐私与推荐设置
                </button>
                <hr class="dd-sep" />
                <button type="button" class="dd-item danger" @click="handleLogout">退出登录</button>
              </div>
            </div>
          </template>
          <template v-else>
            <button type="button" class="icon-btn" aria-label="隐私设置" title="隐私与推荐设置" @click="handleOpenPrivacy">
              <Icon name="shield" :size="15" />
              <span class="hide-md">隐私与推荐设置</span>
            </button>
            <button type="button" class="btn btn-primary btn-sm" @click="session.authOpen = true">
              <Icon name="user" :size="14" />
              <span>登录</span>
            </button>
          </template>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.nav-wrap {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--border);
}
.nav-main { padding: 12px 0; }
.nav-inner {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: space-between;
}
.brand { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.brand-mark {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--ink);
  color: #fff;
  display: grid;
  place-items: center;
}
.brand-name { font-weight: 800; font-size: 17px; letter-spacing: -0.02em; line-height: 1.1; }
.brand-sub { font-size: 9.5px; font-weight: 700; letter-spacing: 0.14em; color: var(--ink-3); }

.search-box {
  flex: 1;
  max-width: 470px;
  display: flex;
  align-items: center;
  gap: 7px;
  background: var(--surface-soft);
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 4px 5px 4px 14px;
  transition: border-color 0.16s, background-color 0.16s, box-shadow 0.16s;
}
.search-box:focus-within {
  background: #fff;
  border-color: var(--ink);
  box-shadow: 0 0 0 3px rgba(20, 21, 23, 0.06);
}
.search-ico { color: var(--ink-3); }
.search-input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 13.5px;
  color: var(--ink);
  min-width: 0;
}
.search-input::-webkit-search-cancel-button {
  display: none;
}
.search-clear {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: none;
  background: rgba(20, 21, 23, 0.08);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.search-btn {
  padding: 6px 15px;
  border-radius: 999px;
  border: none;
  background: var(--ink);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.search-btn:hover { background: #2a2d33; }

.nav-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.icon-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.icon-btn:hover, .icon-btn.router-link-active {
  border-color: var(--ink);
  background: var(--surface-soft);
}
.compare-nav-btn { border-color: var(--ink); background: var(--surface-muted); }
.count-dot {
  background: var(--accent);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
}
.count-dot.dark { background: var(--ink); }

.user-menu { position: relative; }
.user-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 12px 4px 5px;
  border-radius: 999px;
  border: 1px solid var(--border);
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
  width: 228px;
  padding: 8px;
  box-shadow: var(--shadow-lg);
  z-index: 60;
}
.dd-head { padding: 8px 10px; display: flex; justify-content: space-between; align-items: center; }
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
.dd-item.danger { color: var(--accent); }
.dd-sep { border: none; border-top: 1px solid var(--border); margin: 6px 0; }

@media (max-width: 1160px) {
  .hide-md { display: none; }
}
@media (max-width: 960px) {
  .nav-inner { flex-wrap: wrap; gap: 10px; }
  .search-box { order: 3; max-width: none; flex-basis: 100%; }
  .hide-sm { display: none; }
}
@media (max-width: 520px) {
  .brand-sub { display: none; }
  .nav-main { padding: 8px 0; }
  .nav-inner { gap: 8px; }
  .nav-actions { gap: 5px; flex: 0 1 auto; }
  .nav-actions .btn { padding: 7px 11px; }
  .icon-btn { padding: 7px 8px; }
  .brand { gap: 7px; }
  .brand-mark { width: 32px; height: 32px; }
  .brand-name { font-size: 16px; }
  .nav-actions .btn-accent { display: none; }
}
@media (max-width: 375px) {
  .nav-actions [aria-label="隐私设置"] { display: none; }
  .icon-btn { padding: 6px; }
}
</style>
