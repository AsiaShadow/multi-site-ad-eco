<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api, CATEGORY_LABELS, type HistoryItem } from '../api/client'
import Icon from '../components/Icon.vue'
import {
  clearCompare,
  compareStore,
  isInCompare,
  openComparePanel,
  toggleCompareItem
} from '../stores/compare'
import { notify, openPrivacyPanel, refreshHistorySummary, session } from '../stores/session'
import { canRecommend, revokeRecommendation } from '../stores/recommendation'

const items = ref<HistoryItem[]>([])
const paused = ref(false)
const personalized = ref(true)
const loading = ref(false)
const errorMsg = ref('')
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const category = ref('all')

function clearKeyword() {
  keyword.value = ''
  searchInput.value?.focus()
}
const onlyPriceDrop = ref(false)
const clearConfirmOpen = ref(false)
const clearRecommendations = ref(false)
watch(clearConfirmOpen,()=>{ clearRecommendations.value=false })
const choosing = ref(false)
const selected = ref<number[]>([])
const processing = ref(false)
function resetSelection() {
  selected.value = []
  choosing.value = false
  clearConfirmOpen.value = false
}
function selectVisible() {
  selected.value = [...new Set(filteredItems.value.map(x=>x.id))]
}
async function deleteSelected() {
  if(processing.value || !selected.value.length)return
  processing.value = true
  const uid = session.me.id
  const ids = [...selected.value]
  try {
    await api.postHistory({action:'deleteMany', ids})
    if(uid !== session.me.id)return
    items.value = items.value.filter(x=>!ids.includes(x.id))
    session.recentHistory = items.value
    resetSelection()
    notify('已删除所选商品的全部访问记录', 'success')
  } catch(e:any) {
    notify(e.message || '删除失败', 'error')
  } finally { processing.value = false }
}

const categories = [
  { key: 'all', label: '全部类目' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学音频' },
  { key: 'camera', label: '影像摄影' },
  { key: 'outdoor', label: '山野露营' }
]

function getPriceChange(it: HistoryItem): { diff: number; kind: 'drop' | 'rise' } | null {
  if (it.price == null || it.lastPrice == null) return null
  const diff = Number((it.price - it.lastPrice).toFixed(2))
  if (diff < 0) return { diff: Math.abs(diff), kind: 'drop' }
  if (diff > 0) return { diff, kind: 'rise' }
  return null
}

const dropCount = computed(() =>
  items.value.filter((it) => it.available && getPriceChange(it)?.kind === 'drop').length
)

const filteredItems = computed(() =>
  items.value.filter((item) => {
    if (category.value !== 'all' && item.category !== category.value) return false
    if (onlyPriceDrop.value && getPriceChange(item)?.kind !== 'drop') return false
    if (keyword.value.trim()) {
      const q = keyword.value.trim().toLowerCase()
      return (item.title || '').toLowerCase().includes(q)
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
  const today = fmt(now)
  const yest = new Date(now.getTime() - 86400000)
  const yesterday = fmt(yest)
  if (datePart === today) return '今天'
  if (datePart === yesterday) return '昨天'
  return '更早'
}

const grouped = computed(() => {
  const buckets: Record<'今天' | '昨天' | '更早', HistoryItem[]> = { 今天: [], 昨天: [], 更早: [] }
  for (const it of filteredItems.value) {
    buckets[dayBucket(it.visitedAt)].push(it)
  }
  return (['今天', '昨天', '更早'] as const)
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, list: buckets[label] }))
})

let revision = 0
async function loadHistory() {
  const current = ++revision
  resetSelection()
  if (session.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await api.getHistory()
    if(current !== revision)return
    items.value = Array.isArray(res.items) ? res.items : []
    paused.value = Boolean(res.paused)
    personalized.value = res.personalized !== false
    session.recentHistory = items.value
    session.historyPaused = paused.value
    session.historyPersonalized = personalized.value
  } catch (e: any) {
    if(current !== revision)return
    errorMsg.value = e.message || '加载足迹失败'
  } finally {
    if(current===revision) loading.value = false
  }
}

async function deleteItem(id: number) {
  try {
    await api.postHistory({ action: 'delete', id })
    items.value = items.value.filter((x) => x.id !== id)
    session.recentHistory = items.value
    notify('已删除该条浏览足迹', 'info')
  } catch (e: any) {
    notify(e.message || '删除失败', 'error')
  }
}

async function clearAll() {
  if (processing.value) return
  processing.value = true
  const uid=session.me.id
  const revoke=clearRecommendations.value
  try {
    await api.postHistory({ action: 'clear' })
    if (uid!==session.me.id) return
    items.value = []
    clearConfirmOpen.value = false
    void refreshHistorySummary()
    if (!revoke) {
      notify('已清空全部浏览足迹', 'success')
    } else {
      try {
        const result=await revokeRecommendation()
        notify(result.pending ? '足迹已清空，商城已停止发送，平台正在同步撤回。' : '足迹已清空，已撤回自动和单件商品推荐。',result.pending?'info':'success')
      } catch {
        notify('足迹已清空，请在隐私与推荐中确认撤回状态。','error')
      }
    }
  } catch (e: any) {
    notify(e.message || '清空失败', 'error')
  } finally { processing.value=false }
}

async function togglePause() {
  const next = !paused.value
  try {
    await api.postHistory({ action: 'pause', value: next })
    paused.value = next
    session.historyPaused = next
    notify(next ? '已暂停记录新的浏览足迹' : '已恢复记录浏览足迹', 'success')
  } catch (e: any) {
    notify(e.message || '设置失败', 'error')
  }
}

async function togglePersonalize() {
  const next = !personalized.value
  try {
    await api.postHistory({ action: 'personalize', value: next })
    personalized.value = next
    session.historyPersonalized = next
    notify(next ? '已开启本站个性化推荐' : '已关闭本站个性化推荐', 'success')
  } catch (e: any) {
    notify(e.message || '设置失败', 'error')
  }
}

function handleToggleCompare(it: HistoryItem) {
  toggleCompareItem({
    id: it.id,
    title: it.title,
    coverImage: it.image,
    price: it.price ?? null,
    category: it.category
  })
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

onMounted(loadHistory)
watch(() => session.me.id, loadHistory)
</script>

<template>
  <div class="container hist-page">
    <div class="page-head">
      <div>
        <h1>我的足迹</h1>
        <p>按天回访近期浏览商品，实时追踪价格变动、浏览次数并加入 2–4 件参数对比</p>
      </div>
      <div class="head-ops">
        <button type="button" class="btn btn-outline btn-sm" @click="openPrivacyPanel">
          <Icon name="shield" :size="14" /> 隐私与推荐设置
        </button>
        <router-link to="/" class="btn btn-primary btn-sm">返回商城</router-link>
      </div>
    </div>

    <div v-if="session.me.id <= 0" class="card empty">
      <span class="empty-ico"><Icon name="clock" :size="28" /></span>
      <h3>登录后同步管理您的浏览足迹</h3>
      <p>登录后可跨设备查看商品回访记录、价格变动提醒，并随时暂停或清空历史</p>
      <button type="button" class="btn btn-primary btn-sm" @click="session.authOpen = true">立即登录</button>
    </div>

    <template v-else>
      <!-- Control Toolbar -->
      <div class="card ctrl-bar">
        <div class="ctrl-left">
          <div class="search-mini">
            <Icon name="search" :size="14" class="s-ico" />
            <input
              ref="searchInput"
              v-model="keyword"
              type="search"
              placeholder="在足迹中搜索商品…"
              aria-label="在足迹中搜索"
              @keydown.esc="clearKeyword"
            />
            <button
              v-if="keyword"
              type="button"
              class="search-clear"
              aria-label="清空搜索"
              @click="clearKeyword"
            >
              <Icon name="close" :size="12" />
            </button>
          </div>
          <div class="cat-row">
            <button
              v-for="c in categories"
              :key="c.key"
              type="button"
              :class="['cat-chip', { active: category === c.key }]"
              @click="category = c.key"
            >
              {{ c.label }}
            </button>
            <button
              v-if="dropCount > 0"
              type="button"
              :class="['cat-chip drop-filter', { active: onlyPriceDrop }]"
              @click="onlyPriceDrop = !onlyPriceDrop"
            >
              降价商品 ({{ dropCount }})
            </button>
          </div>
        </div>

        <div class="ctrl-right">
          <button
            type="button"
            :class="['btn btn-sm', paused ? 'btn-accent' : 'btn-outline']"
            @click="togglePause"
          >
            <Icon :name="paused ? 'play' : 'pause'" :size="13" />
            <span>{{ paused ? '已暂停记录（点击恢复）' : '暂停记录足迹' }}</span>
          </button>
          <button
            type="button"
            :class="['btn btn-sm', personalized ? 'btn-outline' : 'btn-ghost']"
            @click="togglePersonalize"
          >
            <Icon name="sparkles" :size="13" />
            <span>{{ personalized ? '个性化推荐：开' : '个性化推荐：关' }}</span>
          </button>
          <button v-if="items.length" class="btn btn-outline btn-sm" @click="choosing ? resetSelection() : choosing=true">{{ choosing ? '退出批量' : '批量管理' }}</button>
          <button
            v-if="items.length > 0 && !choosing"
            type="button"
            class="btn btn-ghost btn-sm danger-txt"
            @click="clearConfirmOpen = true"
          >
            <Icon name="trash" :size="13" /> 清空足迹
          </button>
        </div>
      </div>

      <div v-if="choosing" class="batch-actions card">
        <button class="btn btn-outline btn-sm" @click="selectVisible">全选当前结果</button>
        <button class="btn btn-ghost btn-sm" @click="selected=[]">取消选择</button>
        <button class="btn btn-accent btn-sm" :disabled="!selected.length" @click="clearConfirmOpen=true">删除所选（{{ selected.length }}）</button>
      </div>
      <div v-if="paused" class="pause-notice">
        <Icon name="alert" :size="15" />
        <span>已暂停记录本站新足迹。合作网站的自动推荐请在「隐私与推荐设置」中单独管理。</span>
      </div>

      <!-- Unified Compare Status Bar (Synced with Home / Detail / Favorites) -->
      <div v-if="compareStore.seeds.length > 0" class="compare-bar card">
        <span>
          当前账号对比栏已选 <strong class="num">{{ compareStore.seeds.length }}</strong> / 4 件商品
          （支持与首页、详情页跨页继续比较）
        </span>
        <div class="cmp-actions">
          <button type="button" class="btn btn-ghost btn-sm" @click="clearCompare">清空对比</button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="compareStore.seeds.length < 2"
            @click="openComparePanel"
          >
            <Icon name="compare" :size="14" /> 继续比较 ({{ compareStore.seeds.length }})
          </button>
        </div>
      </div>

      <div v-if="loading" class="card empty">正在加载浏览足迹…</div>
      <div v-else-if="errorMsg" class="card empty">
        <span class="empty-ico"><Icon name="alert" :size="26" /></span>
        <p>{{ errorMsg }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="loadHistory">重试</button>
      </div>
      <div v-else-if="grouped.length === 0" class="card empty">
        <span class="empty-ico"><Icon name="clock" :size="26" /></span>
        <h3>{{ items.length === 0 ? '暂无浏览足迹' : '当前筛选下无匹配足迹' }}</h3>
        <p>{{ items.length === 0 ? '浏览商品详情页停留片刻后，将自动沉淀在这里方便回访与比价' : '试试切换全部类目或清空检索词' }}</p>
        <router-link v-if="items.length === 0" to="/" class="btn btn-primary btn-sm">去逛商品</router-link>
        <button v-else type="button" class="btn btn-outline btn-sm" @click="category = 'all'; keyword = ''; onlyPriceDrop = false">
          重置筛选
        </button>
      </div>

      <div v-else class="groups">
        <section v-for="g in grouped" :key="g.label" class="group-sec">
          <h2 class="group-title">{{ g.label }} <span class="num">({{ g.list.length }})</span></h2>
          <div class="hist-grid">
            <article v-for="it in g.list" :key="`${it.id}-${it.visitedAt}`" class="hist-card card">
              <label class="pick-hist" v-if="choosing"><input type="checkbox" :value="it.id" v-model="selected" :aria-label="'选择'+it.title">选择该商品</label>
              <!-- Unavailable Item: do not leak cover or content -->
              <template v-if="!it.available">
                <div class="unavail-box">
                  <Icon name="lock" :size="22" />
                  <span>商品已下架或暂不可查看</span>
                </div>
                <div class="hist-body">
                  <div class="hist-meta">
                    <span class="badge badge-paused">已失效</span>
                    <span class="time num">{{ it.visitedAt }}</span>
                  </div>
                  <div class="hist-foot">
                    <span class="unavail-txt">记录仅保留删除入口</span>
                    <button type="button" class="btn btn-ghost btn-sm danger-txt" @click="deleteItem(it.id)">
                      <Icon name="trash" :size="13" /> 删除
                    </button>
                  </div>
                </div>
              </template>

              <template v-else>
                <router-link :to="`/product/${it.id}`" class="thumb-link">
                  <img :src="it.image" :alt="it.title" @error="onImgError" />
                  <span :class="['badge cat-b', `badge-${it.category}`]">
                    {{ CATEGORY_LABELS[it.category] || it.category }}
                  </span>
                  <span v-if="it.visits && it.visits > 1" class="visit-badge num">看过 {{ it.visits }} 次</span>
                </router-link>

                <div class="hist-body">
                  <div class="hist-meta">
                    <span class="time num">{{ it.visitedAt }}</span>
                    <button
                      type="button"
                      :class="['compare-add hist-cmp', { active: isInCompare(it.id) }]"
                      @click="handleToggleCompare(it)"
                    >
                      <Icon :name="isInCompare(it.id) ? 'check' : 'compare'" :size="11" />
                      <span>{{ isInCompare(it.id) ? '已加对比' : '对比' }}</span>
                    </button>
                  </div>

                  <router-link :to="`/product/${it.id}`" class="hist-title">{{ it.title }}</router-link>

                  <!-- Price & Delta Tracking (compatible with nullable price / lastPrice) -->
                  <div v-if="it.price != null" class="price-track">
                    <strong class="now-price num">¥{{ it.price.toLocaleString('zh-CN') }}</strong>
                    <template v-if="getPriceChange(it)">
                      <span :class="['delta-pill num', getPriceChange(it)?.kind]">
                        {{ getPriceChange(it)?.kind === 'drop' ? '降价' : '涨价' }} ¥{{ getPriceChange(it)?.diff.toLocaleString('zh-CN') }}
                      </span>
                      <span v-if="it.lastPrice != null" class="last-price num">
                        上次 ¥{{ it.lastPrice.toLocaleString('zh-CN') }}
                      </span>
                    </template>
                  </div>

                  <div class="hist-foot">
                    <router-link :to="`/product/${it.id}`" class="btn btn-outline btn-sm">
                      再次查看
                    </router-link>
                    <button type="button" class="btn btn-ghost btn-sm" aria-label="删除记录" @click="deleteItem(it.id)">
                      <Icon name="trash" :size="14" />
                    </button>
                  </div>
                </div>
              </template>
            </article>
          </div>
        </section>
      </div>

      <!-- Clear Confirm Modal -->
      <div v-if="clearConfirmOpen" class="modal-mask" @click.self="clearConfirmOpen = false">
        <div class="modal-sm card" role="dialog" aria-modal="true">
          <h3>{{ choosing ? '删除这 '+selected.length+' 件商品所有日期的足迹？' : '确认清空全部足迹？' }}</h3>
          <p>删除后无法恢复。收藏夹、购物袋和对比栏会保留。</p>
          <label v-if="canRecommend && !choosing" class="clear-recommendations">
            <input id="clearRecommendations" type="checkbox" v-model="clearRecommendations" :disabled="processing">
            同时撤回此浏览器的自动和单件商品推荐
          </label>
          <div class="m-ops">
            <button type="button" class="btn btn-outline btn-sm" @click="clearConfirmOpen = false">取消</button>
            <button type="button" class="btn btn-accent btn-sm" @click="choosing ? deleteSelected() : clearAll()" :disabled="processing">{{ choosing ? '确认删除' : '确认清空' }}</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.hist-page { padding-top: 22px; }
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.page-head h1 { font-size: 24px; font-weight: 800; }
.page-head p { font-size: 13px; color: var(--ink-2); margin-top: 3px; }
.head-ops { display: flex; gap: 8px; flex-wrap: wrap; }

.ctrl-bar {
  padding: 14px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.ctrl-left, .ctrl-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-mini {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--surface-soft);
  padding: 6px 12px;
  border-radius: 999px;
}
.s-ico { color: var(--ink-3); }
.search-mini input { border: none; background: transparent; outline: none; font-size: 13px; width: 160px; min-width: 0; }
.search-mini input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; display: none; }
.search-clear {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: none;
  background: rgba(20, 21, 23, 0.1);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.search-clear:hover { background: rgba(20, 21, 23, 0.18); color: var(--ink); }
.cat-row { display: flex; gap: 5px; flex-wrap: wrap; }
.cat-chip {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.cat-chip.active { background: var(--ink); color: #fff; border-color: var(--ink); }
.cat-chip.drop-filter { border-color: var(--emerald); color: var(--emerald); }
.cat-chip.drop-filter.active { background: var(--emerald); color: #fff; }
.danger-txt { color: var(--accent); }

.pause-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--amber-soft);
  border: 1px solid #fde68a;
  color: #92400e;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  margin-bottom: 14px;
}
.compare-bar {
  padding: 12px 16px;
  margin-bottom: 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  background: var(--surface-muted);
  border-color: var(--ink);
  font-size: 13px;
}
.cmp-actions { display: flex; gap: 8px; }

.empty {
  padding: 52px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--ink-2);
}
.empty-ico {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-3);
  display: grid;
  place-items: center;
}
.empty h3 { font-size: 16px; color: var(--ink); }
.empty p { font-size: 13px; color: var(--ink-3); }

.groups { display: flex; flex-direction: column; gap: 26px; }
.group-title { font-size: 16px; font-weight: 800; margin-bottom: 12px; }
.group-title span { font-size: 13px; font-weight: 500; color: var(--ink-3); }
.hist-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.hist-card { overflow: hidden; display: flex; flex-direction: column; transition: transform 0.18s, box-shadow 0.18s; }
.hist-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
.thumb-link { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: var(--surface-soft); }
.thumb-link img { width: 100%; height: 100%; object-fit: cover; }
.cat-b { position: absolute; left: 10px; top: 10px; }
.visit-badge {
  position: absolute;
  right: 10px;
  bottom: 10px;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(20, 21, 23, 0.8);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.unavail-box {
  aspect-ratio: 4 / 3;
  background: var(--surface-soft);
  color: var(--ink-3);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12.5px;
}
.unavail-txt { font-size: 12px; color: var(--ink-3); }
.hist-body { padding: 13px 14px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
.hist-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.time { font-size: 11.5px; color: var(--ink-3); }
.hist-cmp {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.hist-cmp.active { background: var(--ink); border-color: var(--ink); color: #fff; }
.hist-title {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.38;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.price-track { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.now-price { font-size: 17px; font-weight: 800; color: var(--accent); }
.delta-pill { font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 5px; }
.delta-pill.drop { background: var(--emerald-soft); color: var(--emerald); }
.delta-pill.rise { background: var(--amber-soft); color: var(--amber); }
.last-price { font-size: 11.5px; color: var(--ink-3); text-decoration: line-through; }

.hist-foot { margin-top: auto; padding-top: 4px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(20, 21, 23, 0.56);
  backdrop-filter: blur(5px);
  display: grid;
  place-items: center;
  z-index: 100;
  padding: 16px;
}
.modal-sm { width: 100%; max-width: 380px; padding: 22px; }
.modal-sm h3 { font-size: 18px; margin-bottom: 8px; }
.modal-sm p { font-size: 13px; color: var(--ink-2); margin-bottom: 18px; }
.clear-recommendations { display:flex; align-items:center; gap:8px; cursor:pointer; margin:-5px 0 18px; font-size:13px }
.clear-recommendations input { width:17px; height:17px; flex:none; accent-color:var(--emerald) }
.m-ops { display: flex; justify-content: flex-end; gap: 8px; }

@media (max-width: 1040px) { .hist-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 540px) { .hist-grid { grid-template-columns: 1fr; } }
.pick-hist,.batch-actions{display:flex;align-items:center;gap:9px;padding:12px;flex-wrap:wrap;font-size:13px}
.pick-hist{cursor:pointer}.pick-hist input{width:18px;height:18px;accent-color:var(--accent)}
.batch-actions{position:sticky;top:var(--header-height,98px);z-index:4;margin:10px 0;box-shadow:var(--shadow-md)}
</style>
