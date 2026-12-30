<script setup lang="ts">
import LightMark from './LightMark.vue'
import { computed,watch,onMounted,onBeforeUnmount } from 'vue'
import { refreshInbox, unread, unavailable } from '../stores/inbox'
import { useRoute } from 'vue-router'
import { reelsApi } from '../api/client'
import ReelIcon from './ReelIcon.vue'
import { notify, openPrivacyPanel, reelsSession, refreshMe } from '../stores/session'

const route = useRoute()
const isShortsMode = computed(() => route.name === 'shorts')
const isAdmin = computed(() => reelsSession.me.role === 'ADMIN')

async function handleLogout() {
  try {
    await reelsApi.logout()
    await refreshMe()
    notify('已安全退出登录', 'success')
  } catch (e: any) {
    notify(e.message || '退出失败', 'error')
  }
}
const syncUpdates=()=>{if(!document.hidden)void refreshInbox()}
watch(()=>reelsSession.me.id,()=>refreshInbox(),{immediate:true})
let timer=0
onMounted(()=>{
 window.addEventListener('reels:updates',syncUpdates)
 document.addEventListener('visibilitychange',syncUpdates)
 timer=window.setInterval(syncUpdates,60000)
})
onBeforeUnmount(()=>{
 window.removeEventListener('reels:updates',syncUpdates)
 document.removeEventListener('visibilitychange',syncUpdates)
 window.clearInterval(timer)
})
</script>

<template>
  <div :class="['reels-shell', { 'shorts-mode': isShortsMode }]">
    <!-- Desktop Persistent Sidebar (Zero cross-site links) -->
    <aside class="rail">
      <router-link to="/" class="brand">
        <LightMark /></router-link>

      <nav class="rail-nav" aria-label="主导航">
        <router-link to="/" :class="['nav-item',{active:route.name==='home'&&!route.query.list}]">
          <ReelIcon name="home" :size="20" />
          <span>发现</span>
        </router-link>
        <router-link to="/shorts" class="nav-item" active-class="active">
          <ReelIcon name="film" :size="20" />
          <span>短视频</span>
        </router-link>
        <router-link to="/subscriptions" class="nav-item" active-class="active">
          <ReelIcon name="bell" :size="20" />
          <span>订阅动态</span><b v-if="unread.size&&!unavailable" class="inbox-count" :aria-label="unread.size+' 条未读'">{{unread.size>99?'99+':unread.size}}</b>
        </router-link>
        <div class="group-name">我的片库</div>
        <router-link to="/?list=later" :class="['nav-item',{active:route.query.list==='later'}]">
          <ReelIcon name="clock" :size="20" />稍后观看
        </router-link>
        <router-link to="/?list=saved" :class="['nav-item',{active:route.query.list==='saved'}]">
          <ReelIcon name="bookmark" :size="20" />我的收藏
        </router-link>
        <router-link to="/history" class="nav-item" active-class="active">
          <ReelIcon name="history" :size="20" />
          <span>观看历史</span>
        </router-link>
        <div class="group-name">{{ isAdmin ? '管理' : '创作' }}</div>
        <router-link v-if="!isAdmin" to="/studio" class="nav-item" active-class="active">
          <ReelIcon name="upload" :size="20" />
          <span>创作中心</span>
        </router-link>
        <router-link v-if="isAdmin" to="/review" class="nav-item admin-item" active-class="active">
          <ReelIcon name="check-circle" :size="20" />
          <span>内容审核台</span>
        </router-link>
      </nav>

      <div class="rail-foot">
        <button type="button" class="nav-item privacy-btn" @click="openPrivacyPanel">
          <ReelIcon name="shield" :size="15" />
          <span>隐私与推荐设置</span>
        </button>

        <template v-if="reelsSession.me.id > 0">
          <div class="user-card">
            <div class="u-head">
              <span class="u-av">{{ reelsSession.me.username.slice(0, 1).toUpperCase() }}</span>
              <div class="u-meta">
                <div class="u-name">{{ reelsSession.me.username }}</div>
                <span class="u-role">{{ isAdmin ? '审核管理员' : '创作者 / 观众' }}</span>
              </div>
            </div>
            <button type="button" class="btn btn-glass btn-sm full" @click="handleLogout">退出登录</button>
          </div>
        </template>
        <button v-else type="button" class="btn btn-rose full" @click="reelsSession.authOpen = true">
          <ReelIcon name="user" :size="14" />
          <span>登录 / 注册</span>
        </button>
      </div>
    </aside>

    <!-- Main Content Viewport -->
    <div class="content-pane">
      <slot />
    </div>

    <!-- Mobile Bottom Tab Bar (5 tabs per V2.0 spec: 首页、短视频、发布、订阅、我的) -->
    <nav class="mob-tabs" aria-label="移动端主导航">
      <router-link to="/" class="mtab" exact-active-class="active">
        <ReelIcon name="home" :size="18" />
        <span>首页</span>
      </router-link>
      <router-link to="/shorts" class="mtab" active-class="active">
        <ReelIcon name="film" :size="18" />
        <span>短视频</span>
      </router-link>
      <router-link :to="isAdmin ? '/review' : '/studio'" class="mtab publish-tab" active-class="active">
        <span class="pub-pill"><ReelIcon :name="isAdmin ? 'shield' : 'plus'" :size="18" /></span>
        <span>{{ isAdmin ? '审核' : '发布' }}</span>
      </router-link>
      <router-link to="/subscriptions" class="mtab" active-class="active">
        <ReelIcon name="bell" :size="18" />
        <span>订阅</span><b v-if="unread.size&&!unavailable" class="inbox-count" :aria-label="unread.size+' 条未读'">{{unread.size>99?'99+':unread.size}}</b>
      </router-link>
      <router-link to="/history" class="mtab" active-class="active">
        <ReelIcon name="user" :size="18" />
        <span>我的</span>
      </router-link>
    </nav>
  </div>
</template>

<style scoped>
.reels-shell {
  min-height: 100vh;
  min-height: 100dvh;
  display: grid;
  grid-template-columns: 198px minmax(0,1fr);
  background: var(--bg);
}
.reels-shell.shorts-mode {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}
.rail {
  position: sticky;
  top: 0;
  height: 100vh;
  height: 100dvh;
  overflow-y:auto; background: #121317;
  border-right: 1px solid var(--border);
  padding: 20px 14px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  z-index: 30;
}
.brand { display: flex; align-items: center; gap: 10px; padding: 0 6px; }
.group-name{margin:14px 8px 4px;border-top:1px solid var(--border);padding:19px 6px 3px;font-size:12px;color:#999ba6;letter-spacing:1px}
.rail-nav { display: flex; flex-direction: column; gap: 4px; }
.nav-item {
  display: flex;
  align-items: center;
  gap: 15px;
  padding: 13px 14px;
  border-radius: 10px;
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 15px;
  font-weight: 500;
  color:#cbcbd3;
  cursor: pointer;
  width: 100%;
  text-align: left;
  transition: background-color 0.15s, color 0.15s;
}
.nav-item:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
.nav-item.active { background:#302027;color:#ff6074;font-weight:700; }
.admin-item { color: #fbbf24; }
.privacy-btn { margin-bottom: 10px; border: 1px solid var(--border); }

.rail-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
.user-card {
  padding: 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.u-head { display: flex; align-items: center; gap: 9px; }
.u-av {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--rose);
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.u-meta { min-width: 0; }
.u-name { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.u-role { font-size: 11px; color: var(--text-3); }
.full { width: 100%; }

.content-pane { min-width: 0; min-height: 100vh; min-height: 100dvh; }
.shorts-mode .content-pane { height: 100vh; height: 100dvh; overflow: hidden; }

.mob-tabs { display: none; }

@media (max-width: 900px) {
  .reels-shell { grid-template-columns:minmax(0,1fr); }
  .rail { display: none; }
  .content-pane { padding-bottom: 62px; }
  .shorts-mode .content-pane { padding-bottom: 58px; }
  .mob-tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: 58px;
    background: rgba(11, 13, 18, 0.96);
    backdrop-filter: blur(12px);
    border-top: 1px solid var(--border);
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    align-items: center;
    z-index: 65;
  }
  .mtab {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-2);
    height: 100%;
  }
  .mtab.active { color: #ff6074; }
  .pub-pill {
    width: 36px;
    height: 24px;
    border-radius: 8px;
    background: var(--rose);
    color: #fff;
    display: grid;
    place-items: center;
  }
}
</style>

<style scoped>
.inbox-count{margin-left:auto;border-radius:20px;background:#e63151;color:#fff;font-size:11px;line-height:17px;min-width:17px;text-align:center;padding:0 4px}
.mtab{position:relative}.mtab .inbox-count{position:absolute;top:2px;left:55%;box-shadow:0 0 0 2px #101015}
</style>
