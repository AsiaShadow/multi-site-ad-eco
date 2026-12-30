<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { CAT_LABELS, reelsApi, type HistoryItem } from '../api/client'
import ReelIcon from '../components/ReelIcon.vue'
import {
  markHistoryDeleted,
  notify,
  openPrivacyPanel,
  reelsSession,
  refreshMe
} from '../stores/session'

const router = useRouter()

const loading = ref(true)
const errorMsg = ref('')
const items = ref<HistoryItem[]>([])
const paused = ref(false)
const personalized = ref(true)
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const selectedCat = ref('all')

function clearKeyword() {
  keyword.value = ''
  searchInput.value?.focus()
}
const clearConfirmOpen = ref(false)
const busy = ref(false)

const isAdmin = computed(() => reelsSession.me.role === 'ADMIN')

const categories = [
  { key: 'all', label: '全部' },
  { key: 'sports', label: '运动' },
  { key: 'audio', label: '声学' },
  { key: 'camera', label: '影像' },
  { key: 'outdoor', label: '山野' }
]

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function getDayGroup(visitedAt: string): '今天' | '昨天' | '更早' {
  const datePart = (visitedAt || '').slice(0, 10)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const y = new Date(now.getTime() - 86400000)
  const yesterdayStr = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`
  if (datePart === todayStr) return '今天'
  if (datePart === yesterdayStr) return '昨天'
  return '更早'
}

const filteredItems = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return items.value.filter((it) => {
    if (selectedCat.value !== 'all' && it.category !== selectedCat.value) return false
    if (kw && !(it.title || '').toLowerCase().includes(kw)) return false
    return true
  })
})

const groupedItems = computed(() => {
  const groups: Array<{ label: string; list: HistoryItem[] }> = [
    { label: '今天', list: [] },
    { label: '昨天', list: [] },
    { label: '更早', list: [] }
  ]
  for (const it of filteredItems.value) {
    const label = getDayGroup(it.visitedAt)
    const target = groups.find((g) => g.label === label)
    if (target) target.list.push(it)
  }
  return groups.filter((g) => g.list.length > 0)
})

async function loadHistory() {
  if (reelsSession.me.id <= 0) {
    items.value = []
    loading.value = false
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await reelsApi.getHistory()
    items.value = Array.isArray(res.items) ? res.items : []
    paused.value = Boolean(res.paused)
    personalized.value = res.personalized !== false
    reelsSession.recentHistory = items.value
    reelsSession.historyPaused = paused.value
    reelsSession.historyPersonalized = personalized.value
  } catch (e: any) {
    errorMsg.value = e.message || '加载观看历史失败'
  } finally {
    loading.value = false
  }
}

async function togglePause() {
  if (busy.value) return
  busy.value = true
  const next = !paused.value
  try {
    await reelsApi.postHistory({ action: 'pause', value: next })
    paused.value = next
    reelsSession.historyPaused = next
    if (next) markHistoryDeleted()
    notify(next ? '已暂停记录新的观看历史' : '已恢复记录观看历史', 'success')
  } catch (e: any) {
    notify(e.message || '更新设置失败', 'error')
  } finally {
    busy.value = false
  }
}

async function togglePersonalize() {
  if (busy.value) return
  busy.value = true
  const next = !personalized.value
  try {
    await reelsApi.postHistory({ action: 'personalize', value: next })
    personalized.value = next
    reelsSession.historyPersonalized = next
    notify(next ? '已开启历史个性化推荐' : '已关闭历史个性化推荐', 'success')
  } catch (e: any) {
    notify(e.message || '更新设置失败', 'error')
  } finally {
    busy.value = false
  }
}

async function deleteItem(id: number) {
  markHistoryDeleted(id)
  try {
    await reelsApi.postHistory({ action: 'delete', id })
    items.value = items.value.filter((it) => it.id !== id)
    reelsSession.recentHistory = items.value
    notify('已删除该条观看记录', 'success')
  } catch (e: any) {
    notify(e.message || '删除失败', 'error')
  }
}

async function clearAll() {
  busy.value = true
  markHistoryDeleted()
  try {
    await reelsApi.postHistory({ action: 'clear' })
    items.value = []
    reelsSession.recentHistory = []
    clearConfirmOpen.value = false
    notify('已清空全部观看历史', 'success')
  } catch (e: any) {
    notify(e.message || '清空失败', 'error')
  } finally {
    busy.value = false
  }
}

async function handleLogout() {
  try {
    await reelsApi.logout()
    await refreshMe()
    notify('已退出登录', 'success')
  } catch (e: any) {
    notify(e.message || '退出失败', 'error')
  }
}

onMounted(() => {
  if (reelsSession.loaded) loadHistory()
})

watch(
  () => [reelsSession.loaded, reelsSession.me.id],
  ([loaded]) => {
    if (loaded) loadHistory()
  }
)
</script>

<template>
  <div class="hist-page">
    <!-- Mobile Account Quick Hub (since mobile '我的' tab routes here) -->
    <section class="mob-hub">
      <div class="hub-top">
        <div class="hub-user">
          <span class="hub-av">
            {{ reelsSession.me.id > 0 ? reelsSession.me.username.slice(0, 1).toUpperCase() : '客' }}
          </span>
          <div>
            <strong>{{ reelsSession.me.id > 0 ? reelsSession.me.username : '未登录访客' }}</strong>
            <div class="hub-sub">
              {{ reelsSession.me.id > 0 ? (isAdmin ? '审核管理员' : '已登录账号') : '登录后同步观看历史与创作投稿' }}
            </div>
          </div>
        </div>
        <button
          v-if="reelsSession.me.id <= 0"
          type="button"
          class="btn btn-rose btn-sm"
          @click="reelsSession.authOpen = true"
        >
          登录
        </button>
        <button v-else type="button" class="btn btn-glass btn-sm" @click="handleLogout">退出</button>
      </div>
      <div class="hub-links">
        <router-link to="/?list=later" class="hub-link"><ReelIcon name="clock"/>稍后观看</router-link>
        <router-link to="/?list=saved" class="hub-link"><ReelIcon name="bookmark"/>我的收藏</router-link>
        <router-link v-if="!isAdmin" to="/studio" class="hub-link">
          <ReelIcon name="upload" :size="15" />
          <span>创作中心</span>
        </router-link>
        <router-link v-if="isAdmin" to="/review" class="hub-link admin">
          <ReelIcon name="check-circle" :size="15" />
          <span>内容审核台</span>
        </router-link>
        <button type="button" class="hub-link" @click="openPrivacyPanel">
          <ReelIcon name="shield" :size="15" />
          <span>隐私与推荐设置</span>
        </button>
      </div>
    </section>

    <!-- Page Header -->
    <header class="page-head">
      <div>
        <h1>观看历史</h1>
        <p>前台有效观看满 3 秒自动记录，支持断点续播、暂停记录与独立隐私控制。</p>
      </div>
      <button type="button" class="btn btn-glass btn-sm" @click="openPrivacyPanel">
        <ReelIcon name="shield" :size="14" />
        <span>隐私与推荐设置</span>
      </button>
    </header>

    <!-- Guest Guard -->
    <div v-if="reelsSession.loaded && reelsSession.me.id <= 0" class="state-box">
      <ReelIcon name="lock" :size="28" />
      <h2>登录后管理个人观看历史</h2>
      <p>游客浏览不会上传观看记录；登录账号即可在不同设备续播精彩片段。</p>
      <button type="button" class="btn btn-rose" @click="reelsSession.authOpen = true">立即登录 / 注册</button>
    </div>

    <template v-else>
      <!-- Control Toolbar -->
      <section class="ctrl-panel">
        <div class="search-box">
          <ReelIcon name="search" :size="15" />
          <input
            ref="searchInput"
            v-model="keyword"
            type="search"
            placeholder="筛选历史中的视频标题…"
            aria-label="筛选历史记录"
            @keydown.esc="clearKeyword"
          />
          <button
            v-if="keyword"
            type="button"
            class="search-clear"
            aria-label="清空搜索"
            @click="clearKeyword"
          >
            <ReelIcon name="close" :size="12" />
          </button>
        </div>

        <div class="toggle-group">
          <button
            type="button"
            :class="['btn btn-sm', paused ? 'btn-rose' : 'btn-glass']"
            :disabled="busy"
            @click="togglePause"
          >
            <ReelIcon :name="paused ? 'play' : 'pause'" :size="14" />
            <span>{{ paused ? '已暂停记录（点击恢复）' : '暂停记录历史' }}</span>
          </button>

          <button
            type="button"
            :class="['btn btn-sm', personalized ? 'btn-glass active-mint' : 'btn-glass']"
            :disabled="busy"
            @click="togglePersonalize"
          >
            <ReelIcon name="sparkles" :size="14" />
            <span>{{ personalized ? '历史个性化：开启' : '历史个性化：关闭' }}</span>
          </button>

          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="busy || items.length === 0"
            @click="clearConfirmOpen = true"
          >
            <ReelIcon name="trash" :size="14" />
            <span>清空历史</span>
          </button>
        </div>
      </section>

      <div class="cat-tabs">
        <button
          v-for="c in categories"
          :key="c.key"
          type="button"
          :class="['cat-pill', { active: selectedCat === c.key }]"
          @click="selectedCat = c.key"
        >
          {{ c.label }}
        </button>
      </div>

      <div v-if="paused" class="notice-bar">
        <ReelIcon name="alert" :size="15" />
        <span>当前处于「暂停记录历史」状态，新观看的视频不会被写入历史列表。</span>
      </div>

      <div v-if="loading" class="state-box">正在加载观看历史…</div>

      <div v-else-if="errorMsg" class="state-box">
        <ReelIcon name="alert" :size="26" />
        <h3>加载失败</h3>
        <p>{{ errorMsg }}</p>
        <button type="button" class="btn btn-rose btn-sm" @click="loadHistory">重试</button>
      </div>

      <div v-else-if="groupedItems.length === 0" class="state-box">
        <ReelIcon name="clock" :size="28" />
        <h3>{{ items.length === 0 ? '暂无观看历史' : '没有符合筛选条件的历史记录' }}</h3>
        <p>浏览视频并有效观看满 3 秒后，将自动出现在这里，支持一键断点续播。</p>
        <router-link to="/" class="btn btn-rose btn-sm">去发现首页看视频</router-link>
      </div>

      <!-- Day-Grouped History List -->
      <div v-else class="group-stack">
        <section v-for="g in groupedItems" :key="g.label" class="day-group">
          <h2 class="day-label">{{ g.label }} <span>({{ g.list.length }})</span></h2>
          <div class="hist-list">
            <article v-for="item in g.list" :key="item.id" :class="['hist-row', { unavailable: !item.available }]">
              <template v-if="item.available">
                <div class="h-thumb" @click="router.push({ path: `/watch/${item.id}`, query: { t: String(item.position || 0) } })">
                  <img :src="item.image" :alt="item.title" loading="lazy" />
                  <span v-if="item.position > 0" class="h-pos">看到 {{ formatClock(item.position) }}</span>
                </div>
                <div class="h-info">
                  <router-link :to="{ path: `/watch/${item.id}`, query: { t: String(item.position || 0) } }" class="h-title">
                    {{ item.title }}
                  </router-link>
                  <div class="h-meta">
                    <span class="h-cat">{{ CAT_LABELS[item.category] || item.category }}</span>
                    <span>上次观看：{{ item.visitedAt }}</span>
                  </div>
                  <div class="h-actions">
                    <router-link
                      :to="{ path: `/watch/${item.id}`, query: { t: String(item.position || 0) } }"
                      class="btn btn-rose btn-sm"
                    >
                      <ReelIcon name="play" :size="13" />
                      <span>{{ item.position > 0 ? '继续观看' : '观看视频' }}</span>
                    </router-link>
                    <router-link
                      :to="{ path: `/watch/${item.id}`, query: { fromStart: '1' } }"
                      class="btn btn-glass btn-sm"
                    >
                      从头播放
                    </router-link>
                    <button type="button" class="btn btn-glass btn-sm" @click="deleteItem(item.id)">
                      <ReelIcon name="trash" :size="13" />
                      <span>删除</span>
                    </button>
                  </div>
                </div>
              </template>

              <!-- Unavailable Content Placeholder (No cover or content leak) -->
              <template v-else>
                <div class="h-thumb placeholder">
                  <ReelIcon name="alert" :size="22" />
                </div>
                <div class="h-info">
                  <div class="h-title muted">该视频内容不可用（已下架或暂未公开）</div>
                  <div class="h-meta">
                    <span>观看时间：{{ item.visitedAt }}</span>
                  </div>
                  <div class="h-actions">
                    <button type="button" class="btn btn-glass btn-sm" @click="deleteItem(item.id)">
                      <ReelIcon name="trash" :size="13" />
                      <span>移除记录</span>
                    </button>
                  </div>
                </div>
              </template>
            </article>
          </div>
        </section>
      </div>
    </template>

    <!-- Clear Confirmation Modal -->
    <div v-if="clearConfirmOpen" class="modal-mask" @click.self="clearConfirmOpen = false">
      <div class="confirm-box" role="dialog" aria-modal="true" aria-label="确认清空观看历史">
        <h3>确认清空全部观看历史？</h3>
        <p>清空后将无法恢复已保存的播放断点，且不会再根据历史记录继续续播。</p>
        <div class="confirm-acts">
          <button type="button" class="btn btn-glass" @click="clearConfirmOpen = false">取消</button>
          <button type="button" class="btn btn-rose" :disabled="busy" @click="clearAll">确认清空</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hist-page {
  max-width: 1120px;
  margin: 0 auto;
  padding: 24px 28px 48px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.mob-hub { display: none; }

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.page-head h1 { font-size: 24px; font-weight: 800; }
.page-head p { font-size: 13.5px; color: var(--text-3); margin-top: 4px; }

.ctrl-panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.search-box {
  flex: 1;
  min-width: 220px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--border);
  color: var(--text-3);
}
.search-box input {
  flex: 1;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 13px;
  outline: none;
  min-width: 0;
}
.search-box input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.search-clear {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.12);
  color: var(--text-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.search-clear:hover { background: rgba(255, 255, 255, 0.22); color: #fff; }
.toggle-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.active-mint { border-color: rgba(45, 212, 191, 0.45); color: var(--cyan); }

.cat-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.cat-pill {
  padding: 5px 13px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.cat-pill.active { background: #fff; color: #08090c; border-color: #fff; }

.notice-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px;
  border-radius: 10px;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.35);
  color: #fcd34d;
  font-size: 13px;
}

.state-box {
  padding: 58px 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-2);
}
.state-box h2, .state-box h3 { color: #fff; }
.state-box p { font-size: 13.5px; color: var(--text-3); max-width: 400px; }

.group-stack { display: flex; flex-direction: column; gap: 22px; }
.day-group { display: flex; flex-direction: column; gap: 10px; }
.day-label { font-size: 15px; font-weight: 700; color: #fff; }
.day-label span { font-weight: 500; color: var(--text-3); font-size: 13px; }

.hist-list { display: flex; flex-direction: column; gap: 12px; }
.hist-row {
  display: grid;
  grid-template-columns: 200px 1fr;
  gap: 16px;
  padding: 12px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--border);
}
.hist-row.unavailable { opacity: 0.78; }

.h-thumb {
  position: relative;
  aspect-ratio: 16 / 10;
  border-radius: 10px;
  overflow: hidden;
  background: #000;
  cursor: pointer;
}
.h-thumb img { width: 100%; height: 100%; object-fit: cover; }
.h-thumb.placeholder {
  background: rgba(255, 255, 255, 0.04);
  display: grid;
  place-items: center;
  color: var(--text-3);
  cursor: default;
}
.h-pos {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(8, 9, 12, 0.85);
  color: var(--cyan);
  font-size: 11px;
  font-weight: 700;
}

.h-info { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.h-title { font-size: 16px; font-weight: 700; color: #fff; line-height: 1.35; }
.h-title:hover { color: #fda4af; }
.h-title.muted { color: var(--text-3); }
.h-meta { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--text-3); flex-wrap: wrap; }
.h-cat { padding: 2px 7px; border-radius: 5px; background: rgba(255, 255, 255, 0.07); color: var(--text-2); }
.h-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; }

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.72);
  display: grid;
  place-items: center;
  z-index: 120;
  padding: 16px;
}
.confirm-box {
  width: min(400px, 100%);
  background: #141720;
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.confirm-box p { font-size: 13.5px; color: var(--text-2); line-height: 1.5; }
.confirm-acts { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }

@media (max-width: 900px) {
  .page-head > button{display:none}
  .hist-page { padding: 14px 14px 28px; }
  .mob-hub {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    border-radius: 14px;
    background: var(--surface);
    border: 1px solid var(--border);
  }
  .hub-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .hub-user { display: flex; align-items: center; gap: 10px; }
  .hub-av {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: var(--rose);
    color: #fff;
    font-weight: 800;
    display: grid;
    place-items: center;
  }
  .hub-sub { font-size: 11.5px; color: var(--text-3); margin-top: 2px; }
  .hub-links { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; }
  .hub-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 9px 10px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--border);
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .hub-link.admin { color: #fbbf24; border-color: rgba(251, 191, 36, 0.35); }
}
@media (max-width: 640px) {
  .hist-row { grid-template-columns: 1fr; }
}
</style>
