<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from '../components/Icon.vue'
import { isInCompare, toggleCompareItem } from '../stores/compare'
import QuickBuy from '../components/QuickBuy.vue'
import { notify, session } from '../stores/session'

const items = ref<Product[]>([])
const loading = ref(false)
const category = ref('all')
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)

function clearKeyword() {
  keyword.value = ''
  searchInput.value?.focus()
}

const categories = [
  { key: 'all', label: '全部收藏' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学音频' },
  { key: 'camera', label: '影像摄影' },
  { key: 'outdoor', label: '山野露营' }
]

const availableOnly=ref(false),sort=ref('latest'),issue=ref(''),pending=ref(0),buy=ref<Product|null>(null)
const stocked=(p:Product)=>p.status==='ON_SALE'&&p.stock>0
let generation=0
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return items.value.filter((p) => {
    if(availableOnly.value&&!stocked(p))return false
    if (category.value !== 'all' && p.category !== category.value) return false
    if (kw && !p.title.toLowerCase().includes(kw) && !(p.subtitle || '').toLowerCase().includes(kw)) return false
    return true
  }).sort((a,b)=>sort.value==='low'?a.price-b.price:sort.value==='high'?b.price-a.price:0)
})

async function load() {
  const version=++generation
  issue.value='';loading.value=false
  if (session.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  try {
    const rows=await api.listFavorites()
    if(version===generation)items.value=rows
  } catch (e: any) {
    if(version===generation)issue.value=e.message||'无法读取收藏夹'
  } finally {
    if(version===generation)loading.value = false
  }
}

async function removeFav(p: Product) {
  if(pending.value)return
  const v=generation
  pending.value=p.id
  try{
    const state=await api.toggleFavorite(p.id)
    if(v!==generation)return
    if(!state.favorited)items.value=items.value.filter(i=>i.id!==p.id)
    notify(state.favorited?'收藏状态已更新':'已移出收藏夹','info')
  }catch(e:any){if(v===generation)notify(e.message||'移除失败','error')}
  finally{if(v===generation)pending.value=0}
}
async function quickCart(p: Product) {
  if(pending.value)return
  const v=generation
  pending.value=p.id
  try{
    const fresh=await api.getProduct(p.id)
    if(v!==generation)return
    items.value=items.value.map(i=>i.id===fresh.id?fresh:i)
    if(!stocked(fresh)){notify('库存已更新，当前商品暂不可购买','info');return}
    buy.value=fresh
  }catch(e:any){if(v===generation)notify(e.message||'获取规格失败，请重试','error')}
  finally{if(v===generation)pending.value=0}
}

function handleCompare(p: Product) {
  toggleCompareItem({
    id: p.id,
    title: p.title,
    coverImage: p.coverImage,
    price: p.price,
    category: p.category
  })
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

onMounted(load)
watch(()=>session.me.id,()=>{items.value=[];buy.value=null;pending.value=0;category.value='all';keyword.value='';sort.value='latest';availableOnly.value=false;load()})
</script>

<template>
  <div class="container fav-page">
    <div class="page-head">
      <div>
        <h1>我的收藏</h1>
        <p>集中管理已收藏的严选好物，选规格加购或加入参数对比</p>
      </div>
      <div class="head-ops">
        <router-link to="/history" class="btn btn-outline btn-sm">浏览足迹</router-link>
        <router-link to="/" class="btn btn-primary btn-sm">继续浏览</router-link>
      </div>
    </div>

    <div v-if="session.me.id <= 0" class="card empty">
      <span class="empty-ico"><Icon name="heart" :size="26" /></span>
      <h3>登录后同步查看我的收藏</h3>
      <p>跨设备保存心仪装备，随时追踪库存状态与售价变动</p>
      <button type="button" class="btn btn-primary btn-sm" @click="session.authOpen = true">立即登录</button>
    </div>

    <template v-else>
      <div v-if="items.length > 0" class="card ctrl-bar">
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
        </div>
        <div class="search-mini">
          <Icon name="search" :size="14" class="s-ico" />
          <input
            ref="searchInput"
            v-model="keyword"
            type="search"
            placeholder="筛选收藏商品…"
            aria-label="筛选收藏商品"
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
      </div>

      <div class="fav-tools" v-if="items.length">
        <span>已选出 <b>{{filtered.length}}</b> / {{items.length}} 件</span>
        <label><input type="checkbox" v-model="availableOnly"> 仅看现货</label>
        <select v-model="sort" aria-label="收藏排序"><option value="latest">最近收藏</option><option value="low">价格从低到高</option><option value="high">价格从高到低</option></select>
      </div>
      <div v-if="issue" class="card empty" role="alert">{{issue}}<button class="btn btn-outline" @click="load">重新加载</button></div>
      <div v-else-if="loading" class="card empty">正在同步收藏夹…</div>

      <div v-else-if="filtered.length === 0" class="card empty">
        <span class="empty-ico"><Icon name="heart" :size="26" /></span>
        <h3>{{ items.length === 0 ? '收藏夹暂无商品' : '当前筛选下无匹配收藏' }}</h3>
        <p>{{ items.length === 0 ? '在商品卡片或详情页点击心形图标即可加入收藏' : '试试切换全部收藏或清空搜索词' }}</p>
        <router-link v-if="items.length === 0" to="/" class="btn btn-primary btn-sm">前往首页挑选</router-link>
        <button v-else type="button" class="btn btn-outline btn-sm" @click="category = 'all'; keyword = '';availableOnly=false;sort='latest'">重置筛选</button>
      </div>

      <div v-else class="fav-grid">
        <article v-for="p in filtered" :key="p.id" class="fav-card card">
          <router-link :to="`/product/${p.id}`" class="thumb-link">
            <img :src="p.coverImage" :alt="p.title" @error="onImgError" />
            <span :class="['badge cat-b', `badge-${p.category}`]">{{ CATEGORY_LABELS[p.category] }}</span>
            <span v-if="p.status !== 'ON_SALE'" class="status-tag off">已下架</span>
            <span v-else-if="p.stock <= 0" class="status-tag off">暂时缺货</span>
            <span v-else-if="p.stock <= 50" class="status-tag low">仅余 {{ p.stock }} 件</span>
          </router-link>

          <div class="fav-body">
            <div class="meta-row num">
              <span><Icon name="star" :size="12" class="star-ico" /> {{ p.rating.toFixed(1) }}</span>
              <span>已售 {{ p.salesCount }}</span>
            </div>
            <router-link :to="`/product/${p.id}`" class="fav-title">{{ p.title }}</router-link>
            <div class="price-line">
              <strong class="num">¥{{ p.price.toLocaleString('zh-CN') }}</strong>
              <span v-if="p.originalPrice > p.price" class="orig num">¥{{ p.originalPrice.toLocaleString('zh-CN') }}</span>
            </div>

            <div class="fav-foot">
              <button
                type="button"
                class="btn btn-primary btn-sm flex-1"
                :disabled="!!pending||p.status !== 'ON_SALE' || p.stock <= 0"
                @click="quickCart(p)"
              >
                <Icon name="bag" :size="13" />
                <span>{{pending===p.id?'读取中…':p.status !== 'ON_SALE' ? '已下架' : p.stock <= 0 ? '缺货' : '加入购物袋' }}</span>
              </button>
              <button
                type="button"
                :class="['btn btn-sm compare-add', isInCompare(p.id) ? 'btn-primary' : 'btn-outline']"
                :title="isInCompare(p.id) ? '移出对比' : '加入对比'"
                @click="handleCompare(p)"
              >
                <Icon :name="isInCompare(p.id) ? 'check' : 'compare'" :size="13" />
              </button>
              <button type="button" class="btn btn-ghost btn-sm" aria-label="移出收藏" @click="removeFav(p)">
                <Icon name="trash" :size="14" />
              </button>
            </div>
          </div>
        </article>
      </div>
    </template>
  </div>
 <QuickBuy v-if="buy" :product="buy" @close="buy=null"/>
</template>

<style scoped>
.fav-tools{display:flex;flex-wrap:wrap;gap:12px;align-items:center;color:#625c56;font-size:14px;margin:16px 0}
.fav-tools span{margin-right:auto}.fav-tools label{display:flex;align-items:center;gap:4px}.fav-tools input{accent-color:#b23223}
.fav-tools select{padding:9px;border:1px solid #ddd6d1;border-radius:10px;color:var(--ink);background:#fff;font:inherit}
@media(max-width:430px){.fav-tools{gap:8px;font-size:13px}.fav-tools select{max-width:118px}}
.fav-page { padding-top: 22px; }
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
.head-ops { display: flex; gap: 8px; }

.ctrl-bar {
  padding: 12px 16px;
  margin-bottom: 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.cat-row { display: flex; gap: 6px; flex-wrap: wrap; }
.cat-chip {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.cat-chip.active { background: var(--ink); color: #fff; border-color: var(--ink); }
.search-mini {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--surface-soft);
  padding: 6px 12px;
  border-radius: 999px;
}
.s-ico { color: var(--ink-3); }
.search-mini input { border: none; background: transparent; outline: none; font-size: 13px; width: 170px; min-width: 0; }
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

.empty {
  padding: 56px 20px;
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

.fav-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.fav-card { overflow: hidden; display: flex; flex-direction: column; transition: transform 0.18s, box-shadow 0.18s; }
.fav-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-md); }
.thumb-link { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: var(--surface-soft); }
.thumb-link img { width: 100%; height: 100%; object-fit: cover; }
.cat-b { position: absolute; left: 10px; top: 10px; }
.status-tag {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
}
.status-tag.off { background: rgba(20, 21, 23, 0.85); color: #fff; }
.status-tag.low { background: rgba(255, 251, 235, 0.94); color: var(--amber); }

.fav-body { padding: 13px 14px; display: flex; flex-direction: column; gap: 7px; flex: 1; }
.meta-row { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--ink-3); }
.star-ico { color: #f59e0b; }
.fav-title {
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.38;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.price-line { display: flex; align-items: baseline; gap: 7px; }
.price-line strong { color: var(--accent); font-size: 18.5px; font-weight: 800; }
.orig { font-size: 12px; color: var(--ink-3); text-decoration: line-through; }
.fav-foot { margin-top: auto; padding-top: 6px; display: flex; align-items: center; gap: 6px; }
.flex-1 { flex: 1; }

@media (max-width: 1040px) { .fav-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 540px) { .fav-grid { grid-template-columns: 1fr; } }
</style>
