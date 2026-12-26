<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import Icon from './Icon.vue'
import {
  notify,
  refreshMe,
  session,
  startPersonalizationLink,
  unlinkPersonalization
} from '../stores/session'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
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
  router.push({ path: '/', query: keyword.value.trim() ? { q: keyword.value.trim() } : {} })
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
    <div class="utility-bar">
      <div class="container utility-inner">
        <span class="utility-note">官方自营 · 7天无理由退换</span>
        <nav class="site-links" aria-label="关联站点">
          <a href="/mall/" class="site-link active">星选商城</a>
          <a href="/news/" class="site-link">潮汐资讯</a>
          <a href="/reels/" class="site-link">光年视界</a>
          <a href="/ads/" class="site-link">聚量智投</a>
        </nav>
      </div>
    </div>

    <div class="nav-main">
      <div class="container nav-inner">
        <router-link to="/" class="brand">
          <span class="brand-mark">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3 20 8v8l-8 5-8-5V8l8-5Z" stroke="currentColor" stroke-width="2" />
              <path d="M12 12 20 8M12 12v9M12 12 4 8" stroke="currentColor" stroke-width="1.6" opacity="0.65" />
            </svg>
          </span>
          <div>
            <div class="brand-name">星选商城</div>
            <div class="brand-sub">STARMALL</div>
          </div>
        </router-link>

        <form class="search-box" @submit.prevent="doSearch">
          <Icon name="search" :size="16" class="search-ico" />
          <input
            v-model="keyword"
            class="search-input"
            type="search"
            placeholder="搜索碳板跑鞋、降噪耳机、微单相机、露营帐篷…"
            aria-label="搜索商品"
          />
          <button type="submit" class="search-btn">搜索</button>
        </form>

        <div class="nav-actions">
          <template v-if="session.me.id > 0">
            <button
              v-if="!session.me.linked"
              class="btn btn-sm link-pill"
              @click="startPersonalizationLink"
              title="授权跨站个性化推荐"
            >
              <Icon name="sparkles" :size="14" />
              <span>关联个性化推荐</span>
            </button>
            <button
              v-else
              class="btn btn-sm linked-pill"
              @click="unlinkPersonalization"
              title="点击可撤回个性化授权"
            >
              <Icon name="check" :size="14" />
              <span>已关联个性化</span>
            </button>
          </template>

          <router-link v-if="session.me.role === 'MERCHANT'" to="/merchant" class="btn btn-sm btn-accent">
            <Icon name="store" :size="14" />
            <span>商家中心</span>
          </router-link>

          <router-link to="/favorites" class="icon-btn" aria-label="我的收藏" title="我的收藏">
            <Icon name="heart" :size="16" />
            <span class="hide-sm">收藏</span>
          </router-link>

          <button class="icon-btn" aria-label="购物袋" title="购物袋" @click="session.cartOpen = true">
            <Icon name="bag" :size="16" />
            <span class="hide-sm">购物袋</span>
            <span v-if="session.cart.totalCount > 0" class="count-dot">{{ session.cart.totalCount }}</span>
          </button>

          <template v-if="session.me.id > 0">
            <div ref="menuRef" class="user-menu">
              <button class="user-chip" @click="menuOpen = !menuOpen" :aria-expanded="menuOpen">
                <span class="avatar">{{ session.me.username.slice(0, 1).toUpperCase() }}</span>
                <span class="hide-sm">{{ session.me.username }}</span>
              </button>
              <div v-if="menuOpen" class="dropdown card">
                <div class="dd-head">
                  <strong>{{ session.me.username }}</strong>
                  <span class="dd-role">{{ session.me.role === 'MERCHANT' ? '认证商家' : '会员' }}</span>
                </div>
                <router-link v-if="session.me.role === 'MERCHANT'" to="/merchant" class="dd-item" @click="menuOpen = false">
                  <Icon name="store" :size="14" /> 商家商品与推广中心
                </router-link>
                <router-link to="/favorites" class="dd-item" @click="menuOpen = false">
                  <Icon name="heart" :size="14" /> 我的收藏夹
                </router-link>
                <button v-if="!session.me.linked" class="dd-item" @click="startPersonalizationLink">
                  <Icon name="sparkles" :size="14" /> 关联个性化推荐
                </button>
                <button v-else class="dd-item" @click="unlinkPersonalization">
                  <Icon name="shield" :size="14" /> 撤回个性化授权
                </button>
                <hr class="dd-sep" />
                <button class="dd-item danger" @click="handleLogout">退出登录</button>
              </div>
            </div>
          </template>
          <button v-else class="btn btn-primary btn-sm" @click="session.authOpen = true">
            <Icon name="user" :size="14" />
            <span>登录</span>
          </button>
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
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border);
}
.utility-bar {
  background: #111315;
  color: #a1a1aa;
  font-size: 12px;
}
.utility-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 30px;
  padding-top: 3px;
  padding-bottom: 3px;
  flex-wrap: wrap;
}
.utility-note {
  color: #9ca3af;
}
.site-links {
  display: flex;
  align-items: center;
  gap: 10px 18px;
  flex-wrap: wrap;
}
.site-link {
  color: #a1a1aa;
  transition: color 0.15s;
}
.site-link:hover, .site-link.active {
  color: #fff;
  font-weight: 600;
}
.nav-main {
  padding: 11px 0;
}
.nav-inner {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: space-between;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.brand-mark {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--ink);
  color: #fff;
  display: grid;
  place-items: center;
}
.brand-name {
  font-weight: 800;
  font-size: 17px;
  letter-spacing: -0.02em;
  line-height: 1.1;
}
.brand-sub {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--ink-3);
}
.search-box {
  flex: 1;
  max-width: 480px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--surface-soft);
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 4px 5px 4px 14px;
  transition: border-color 0.16s, background-color 0.16s, box-shadow 0.16s;
}
.search-box:focus-within {
  background: #fff;
  border-color: var(--ink);
  box-shadow: 0 0 0 3px rgba(17, 19, 21, 0.06);
}
.search-ico {
  color: var(--ink-3);
}
.search-input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 13.5px;
  color: var(--ink);
  min-width: 0;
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
  transition: background-color 0.15s;
}
.search-btn:hover {
  background: #272b30;
}
.nav-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.link-pill {
  background: #eff6ff;
  color: #1d4ed8;
  border-color: #bfdbfe;
}
.link-pill:hover {
  background: #dbeafe;
  border-color: #93c5fd;
}
.linked-pill {
  background: #ecfdf5;
  color: #047857;
  border-color: #a7f3d0;
}
.linked-pill:hover {
  background: #d1fae5;
}
.icon-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.icon-btn:hover {
  border-color: var(--ink);
  background: var(--surface-soft);
}
.count-dot {
  background: var(--accent);
  color: #fff;
  font-size: 11px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
}
.user-menu {
  position: relative;
}
.user-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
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
  width: 224px;
  padding: 8px;
  box-shadow: var(--shadow-lg);
  z-index: 60;
}
.dd-head {
  padding: 8px 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.dd-role {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-2);
}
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
.dd-item:hover {
  background: var(--surface-soft);
}
.dd-item.danger {
  color: var(--accent);
}
.dd-sep {
  border: none;
  border-top: 1px solid var(--border);
  margin: 6px 0;
}

@media (max-width: 960px) {
  .nav-inner {
    flex-wrap: wrap;
    gap: 10px;
  }
  .search-box {
    order: 3;
    max-width: none;
    flex-basis: 100%;
  }
  .hide-sm {
    display: none;
  }
}
@media (max-width: 520px) {
  .utility-note { display: none; }
  .brand-sub { display: none; }
  .nav-main { padding: 8px 0; }
  .nav-actions { gap: 6px; }
  .link-pill, .linked-pill { padding: 5px 10px; font-size: 11.5px; }
  .icon-btn { padding: 6px 9px; }
}
</style>
