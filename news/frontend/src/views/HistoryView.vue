<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { CHANNEL_LABELS, newsApi, type HistoryItem } from '../api/client'
import { clearReadMemory, removeReadMemory } from '../api/readMemory'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify, openPrivacyPanel, refreshHistorySummary } from '../stores/session'

const items = ref<HistoryItem[]>([])
const paused = ref(false)
const personalized = ref(true)
const loading = ref(false)
const errorMsg = ref('')
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const channel = ref('all')
const phase = ref('all')
const progressOf=(it:HistoryItem)=>Math.max(0,Math.min(100,Math.round(it.position||0)))
const matches=(it:HistoryItem,key:string)=>key==='all'||(it.available&&(key==='done'?progressOf(it)>=95:progressOf(it)<95))
const stages=computed(()=>[['all','全部'],['open','未读完'],['done','已读完']].map(([key,label])=>({
  key,label,count:matching.value.filter(it=>matches(it,key)).length
})))
const nextRead=computed(()=>filtered.value.find(it=>matches(it,'open')&&it.position>5))
const filtered=computed(()=>matching.value.filter(it=>matches(it,phase.value)))
function resetFilters(){phase.value='all';channel.value='all';keyword.value=''}
let requestId=0

function clearKeyword() {
  keyword.value = ''
  searchInput.value?.focus()
}
const clearConfirmOpen = ref(false)

const channels = [
  { key: 'all', label: '全部频道' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学科技' },
  { key: 'camera', label: '影像视觉' },
  { key: 'outdoor', label: '山野户外' }
]

const matching = computed(() =>
  items.value.filter((it) => {
    if (channel.value !== 'all' && it.category !== channel.value) return false
    if (keyword.value.trim()) {
      return (it.title || '').toLowerCase().includes(keyword.value.trim().toLowerCase())
    }
    return true
  })
)

function dayBucket(visitedAt: string): '今天' | '昨天' | '更早' {
  if (!visitedAt) return '更早'
  const datePart = visitedAt.slice(0, 10)
  const now = new Date()
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (datePart === fmt(now)) return '今天'
  if (datePart === fmt(new Date(now.getTime() - 86400000))) return '昨天'
  return '更早'
}

const grouped = computed(() => {
  const map: Record<'今天' | '昨天' | '更早', HistoryItem[]> = { 今天: [], 昨天: [], 更早: [] }
  for (const it of filtered.value) map[dayBucket(it.visitedAt)].push(it)
  return (['今天', '昨天', '更早'] as const)
    .filter((k) => map[k].length > 0)
    .map((k) => ({ label: k, list: map[k] }))
})

async function load() {
  const run=++requestId
  if (newsSession.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await newsApi.getHistory()
    if(run!==requestId)return
    items.value = Array.isArray(res.items) ? res.items : []
    paused.value = Boolean(res.paused)
    personalized.value = res.personalized !== false
    newsSession.recentHistory = items.value
    newsSession.historyPaused = paused.value
    newsSession.historyPersonalized = personalized.value
  } catch (e: any) {
    if(run!==requestId)return
    errorMsg.value = e.message || '加载阅读历史失败'
  } finally {
    if(run===requestId)loading.value = false
  }
}

async function deleteItem(id: number) {
  try {
    await newsApi.postHistory({ action: 'delete', id })
    removeReadMemory(newsSession.me.id, id)
    newsSession.historyEpoch += 1
    items.value = items.value.filter((x) => x.id !== id)
    newsSession.recentHistory = items.value
    notify('已删除该条阅读记录', 'info')
  } catch (e: any) {
    notify(e.message || '删除失败', 'error')
  }
}

async function clearAll() {
  try {
    await newsApi.postHistory({ action: 'clear' })
    clearReadMemory(newsSession.me.id)
    newsSession.historyEpoch += 1
    items.value = []
    clearConfirmOpen.value = false
    await refreshHistorySummary()
    notify('已清空阅读历史（收藏文章不受影响）', 'success')
  } catch (e: any) {
    notify(e.message || '清空失败', 'error')
  }
}

async function togglePause() {
  const next = !paused.value
  try {
    await newsApi.postHistory({ action: 'pause', value: next })
    paused.value = next
    newsSession.historyPaused = next
    notify(next ? '已暂停保存阅读历史' : '已恢复保存阅读历史', 'success')
  } catch (e: any) {
    notify(e.message || '设置失败', 'error')
  }
}

async function togglePersonalize() {
  const next = !personalized.value
  try {
    await newsApi.postHistory({ action: 'personalize', value: next })
    personalized.value = next
    newsSession.historyPersonalized = next
    notify(next ? '已开启本站个性化推荐' : '已关闭本站个性化推荐', 'success')
  } catch (e: any) {
    notify(e.message || '设置失败', 'error')
  }
}

onMounted(load)
watch(() => newsSession.me.id, () => {
  items.value=[];resetFilters();clearConfirmOpen.value=false;load()
})
</script>

<template>
  <div class="container hist-page">
    <div class="head">
      <div>
        <h1>阅读历史</h1>
        <p>继续阅读未读完的深度报道，随时暂停、单删或清空记录</p>
      </div>
      <div class="head-ops">
        <button class="btn btn-outline btn-sm" @click="openPrivacyPanel">
          <NewsIcon name="shield" :size="13" /> 隐私与推荐设置
        </button>
        <router-link to="/" class="btn btn-outline btn-sm">返回头条</router-link>
      </div>
    </div>

    <div v-if="newsSession.me.id <= 0" class="card empty">
      <span class="empty-ico"><NewsIcon name="clock" :size="26" /></span>
      <h3>登录后同步管理阅读历史</h3>
      <p>记录跨设备阅读进度，随时一键续读</p>
      <button class="btn btn-primary btn-sm" @click="newsSession.authOpen = true">立即登录</button>
    </div>

    <template v-else>
      <div class="card ctrl-bar">
        <div class="ctrl-left">
          <div class="search-mini">
            <NewsIcon name="search" :size="14" class="s-ico" />
            <input
              ref="searchInput"
              v-model="keyword"
              type="search"
              placeholder="搜索已读文章标题…"
              aria-label="搜索阅读历史"
              @keydown.esc="clearKeyword"
            />
            <button
              v-if="keyword"
              type="button"
              class="search-clear"
              aria-label="清空搜索"
              @click="clearKeyword"
            >
              <NewsIcon name="close" :size="12" />
            </button>
          </div>
          <div class="ch-row">
            <button
              v-for="c in channels"
              :key="c.key"
              :class="['ch-chip', { active: channel === c.key }]"
              @click="channel = c.key"
            >
              {{ c.label }}
            </button>
          </div>
        </div>
        <div class="ctrl-right">
          <button :class="['btn btn-sm', paused ? 'btn-crimson' : 'btn-outline']" @click="togglePause">
            <NewsIcon :name="paused ? 'play' : 'pause'" :size="12" />
            <span>{{ paused ? '已暂停（点击恢复）' : '暂停记录' }}</span>
          </button>
          <button class="btn btn-outline btn-sm" @click="togglePersonalize">
            <NewsIcon name="sparkles" :size="12" />
            <span>{{ personalized ? '个性化：开' : '个性化：关' }}</span>
          </button>
          <button v-if="items.length > 0" class="btn btn-outline btn-sm danger-txt" @click="clearConfirmOpen = true">
            <NewsIcon name="trash" :size="12" /> 清空历史
          </button>
        </div>
      </div>

      <section v-if="items.length&&!loading&&!errorMsg" class="shelf" aria-label="阅读进度">
        <div class="shelf-tabs">
          <button v-for="f in stages" :key="f.key" :aria-pressed="phase===f.key" @click="phase=f.key">{{f.label}} <span>{{f.count}}</span></button>
        </div>
        <div class="shelf-lead" v-if="nextRead">
          <img :src="nextRead.image" alt="">
          <div class="resume-text">
            <small>接着读　·　{{CHANNEL_LABELS[nextRead.category]}}　{{progressOf(nextRead)}}%</small>
            <strong>{{nextRead.title}}</strong>
            <div class="shelf-track"><i :style="{width:progressOf(nextRead)+'%'}"></i></div>
          </div>
          <router-link class="continue-story" :to="'/article/'+nextRead.id+'?pos='+progressOf(nextRead)">继续阅读 →</router-link>
          <router-link class="restart-story" :to="'/article/'+nextRead.id+'?fromStart=1'">从头读</router-link>
        </div>
      </section>
      <div v-if="paused" class="pause-bar">
        <NewsIcon name="alert" :size="14" />
        <span>当前已暂停保存新的阅读历史，主动收藏与既有历史不受影响。</span>
      </div>

      <div v-if="loading" class="card empty">加载阅读历史中…</div>
      <div v-else-if="errorMsg" class="card empty">
        <p>{{ errorMsg }}</p>
        <button class="btn btn-primary btn-sm" @click="load">重试</button>
      </div>
      <div v-else-if="grouped.length === 0" class="card empty">
        <span class="empty-ico"><NewsIcon name="clock" :size="26" /></span>
        <h3>{{ items.length === 0 ? '暂无阅读历史' : '当前筛选下无匹配记录' }}</h3>
        <p>{{ items.length === 0 ? '打开任意报道阅读片刻后，将自动保存在此处' : '试试切换全部频道或清除关键词' }}</p>
        <router-link v-if="items.length === 0" to="/" class="btn btn-primary btn-sm">去读头条</router-link>
        <button v-else class="btn btn-outline btn-sm" @click="resetFilters">重置筛选</button>
      </div>

      <div v-else class="groups">
        <section v-for="g in grouped" :key="g.label" class="group">
          <h2 class="group-title">{{ g.label }} <span>({{ g.list.length }})</span></h2>
          <div class="list">
            <article v-for="it in g.list" :key="`${it.id}-${it.visitedAt}`" class="row card">
              <template v-if="!it.available">
                <div class="unavail-thumb">
                  <NewsIcon name="lock" :size="20" />
                </div>
                <div class="row-body">
                  <div class="row-top">
                    <span class="ch-badge">已撤回</span>
                    <span class="time">{{ it.visitedAt }}</span>
                  </div>
                  <h3 class="row-title muted-title">该文章已撤回或暂不可访问</h3>
                  <div class="row-foot">
                    <span class="pct-note">仅保留删除入口</span>
                    <button class="btn btn-outline btn-sm danger-txt" @click="deleteItem(it.id)">
                      <NewsIcon name="trash" :size="12" /> 删除
                    </button>
                  </div>
                </div>
              </template>

              <template v-else>
                <router-link :to="`/article/${it.id}?pos=${it.position}`" class="row-thumb">
                  <img :src="it.image" :alt="it.title" />
                </router-link>
                <div class="row-body">
                  <div class="row-top">
                    <span :class="['ch-badge', `ch-${it.category}`]">{{ CHANNEL_LABELS[it.category] || it.category }}</span>
                    <span class="time">{{ it.visitedAt }}</span>
                  </div>
                  <router-link :to="`/article/${it.id}?pos=${it.position}`" class="row-title">
                    {{ it.title }}
                  </router-link>
                  <div class="prog-line">
                    <div class="prog-track">
                      <div class="prog-fill" :style="{ width: Math.min(100, Math.max(0, it.position)) + '%' }"></div>
                    </div>
                    <span class="pct-note">{{ it.position >= 95 ? '已读完' : `已读 ${it.position}%` }}</span>
                  </div>
                  <div class="row-foot">
                    <div class="foot-btns">
                      <router-link :to="`/article/${it.id}?pos=${it.position}`" class="btn btn-primary btn-sm">
                        {{ it.position > 5 && it.position < 95 ? `继续阅读 (${it.position}%)` : '打开阅读' }}
                      </router-link>
                      <router-link v-if="it.position > 5" :to="`/article/${it.id}?fromStart=1`" class="btn btn-outline btn-sm">
                        从头阅读
                      </router-link>
                    </div>
                    <button class="btn btn-outline btn-sm" aria-label="删除记录" @click="deleteItem(it.id)">
                      <NewsIcon name="trash" :size="13" />
                    </button>
                  </div>
                </div>
              </template>
            </article>
          </div>
        </section>
      </div>

      <div v-if="clearConfirmOpen" class="mask" @click.self="clearConfirmOpen = false">
        <div class="modal card" role="dialog" aria-modal="true">
          <h3>确认清空全部阅读历史？</h3>
          <p>清空后记录不可恢复，你的文章收藏夹不会被删除。</p>
          <div class="m-ops">
            <button class="btn btn-outline btn-sm" @click="clearConfirmOpen = false">取消</button>
            <button class="btn btn-crimson btn-sm" @click="clearAll">确认清空</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.hist-page { padding-top: 22px; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-bottom: 18px; flex-wrap: wrap; }
.head h1 { font-family: var(--serif); font-size: 24px; }
.head p { font-size: 13px; color: var(--ink-2); margin-top: 3px; }
.head-ops { display: flex; gap: 8px; flex-wrap: wrap; }

.ctrl-bar {
  padding: 13px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.ctrl-left, .ctrl-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-mini { display: flex; align-items: center; gap: 6px; background: var(--surface-soft); padding: 6px 12px; border-radius: 999px; }
.s-ico { color: var(--ink-3); }
.search-mini input { border: none; background: transparent; outline: none; font-size: 13px; width: 165px; min-width: 0; }
.search-mini input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; display: none; }
.search-clear {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: none;
  background: rgba(23, 25, 35, 0.09);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.search-clear:hover { background: rgba(23, 25, 35, 0.16); color: var(--ink); }
.ch-row { display: flex; gap: 5px; flex-wrap: wrap; }
.ch-chip {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.ch-chip.active { background: var(--crimson); color: #fff; border-color: var(--crimson); }
.danger-txt { color: var(--crimson); }

.pause-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  margin-bottom: 14px;
}
.empty { padding: 52px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--ink-2); }
.empty-ico { width: 54px; height: 54px; border-radius: 50%; background: var(--surface-soft); color: var(--ink-3); display: grid; place-items: center; }
.empty h3 { font-size: 16px; color: var(--ink); }
.empty p { font-size: 13px; color: var(--ink-3); }

.groups { display: flex; flex-direction: column; gap: 24px; }
.group-title { font-family: var(--serif); font-size: 17px; margin-bottom: 10px; }
.group-title span { font-size: 13px; font-weight: 500; color: var(--ink-3); }
.list { display: flex; flex-direction: column; gap: 12px; }
.row { display: grid; grid-template-columns: 180px 1fr; gap: 16px; padding: 14px; align-items: center; }
.row-thumb { aspect-ratio: 16 / 10; border-radius: 8px; overflow: hidden; background: var(--surface-soft); }
.row-thumb img { width: 100%; height: 100%; object-fit: cover; }
.unavail-thumb { aspect-ratio: 16 / 10; border-radius: 8px; background: var(--surface-soft); color: var(--ink-3); display: grid; place-items: center; }
.row-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.row-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.time { font-size: 12px; color: var(--ink-3); }
.row-title { font-family: var(--serif); font-size: 17px; font-weight: 800; line-height: 1.38; }
.muted-title { color: var(--ink-3); font-weight: 600; }
.prog-line { display: flex; align-items: center; gap: 10px; }
.prog-track { flex: 1; max-width: 240px; height: 5px; border-radius: 999px; background: var(--surface-soft); overflow: hidden; }
.prog-fill { height: 100%; background: var(--crimson); }
.pct-note { font-size: 12px; color: var(--ink-3); }
.row-foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.foot-btns { display: flex; gap: 8px; flex-wrap: wrap; }

.mask { position: fixed; inset: 0; background: rgba(20,20,22,0.56); backdrop-filter: blur(4px); display: grid; place-items: center; z-index: 100; padding: 16px; }
.modal { width: 100%; max-width: 380px; padding: 22px; }
.modal h3 { font-size: 18px; margin-bottom: 8px; }
.modal p { font-size: 13px; color: var(--ink-2); margin-bottom: 18px; }
.m-ops { display: flex; justify-content: flex-end; gap: 8px; }

@media (max-width: 640px) {
  .row { grid-template-columns: 1fr; }
}
.shelf{margin-block:18px}.shelf-tabs,.shelf-tabs button{display:flex;align-items:center;gap:6px}
.shelf-tabs button:hover{color:#a52326}.shelf-tabs button{appearance:none;border:0;background:none;cursor:pointer;font-family:inherit;font-size:14px;color:#675f59;min-height:40px;padding:6px 12px;border-bottom:2px solid transparent;font-weight:600}
.shelf-tabs button[aria-pressed=true]{border-color:#b52225;color:#b52225}.shelf-tabs span{font-size:12px;opacity:.82}
.shelf-lead{display:grid;grid-template-columns:138px minmax(0,1fr) auto auto;align-items:center;gap:20px;background:linear-gradient(105deg,#fff,#fcf3ed);padding:18px;border:1px solid #eddfd8;border-radius:16px;margin-top:12px;box-shadow:0 6px 20px #60221105}
.shelf-lead img{height:90px;width:100%;object-fit:cover;border-radius:9px}
.resume-text small{color:#9f3329;font-weight:650;font-size:12px}
.resume-text strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-block:5px 12px;font-size:17px;line-height:1.5}
.shelf-track{height:4px;max-width:360px;background:#eaddd6;border-radius:5px;overflow:hidden}.shelf-track i{display:block;height:100%;background:#c2382b}
.shelf-lead a{display:grid;place-items:center;font-size:14px;min-height:40px;border-radius:22px;transition:background .2s;font-weight:600}
.continue-story{padding-inline:18px;background:#b82222;color:white}.continue-story:hover{color:#fff;background:#971b1b}
.restart-story{color:#714740;padding-inline:8px}.restart-story:hover{background:#f7e5de}
@media(max-width:760px){
.shelf-lead{grid-template-columns:92px minmax(0,1fr);gap:12px;padding:14px}
.resume-text strong{font-size:15px}.shelf-lead img{height:82px}.shelf-lead .continue-story{grid-column:2;grid-row:2}.restart-story{grid-column:1;grid-row:2}
.shelf-tabs{justify-content:space-between}.shelf-tabs button{padding-inline:6px;font-size:13px}
}
</style>
