<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, CATEGORY_LABELS, type HistoryItem, type Product } from '../api/client'
import QuickBuy from '../components/QuickBuy.vue'
import RecommendationEntry from '../components/RecommendationEntry.vue'
import Icon from '../components/Icon.vue'
import { isInCompare, toggleCompareItem } from '../stores/compare'
import {
  notify,
  refreshCart,
  reportBehaviorIfAllowed,
  session
} from '../stores/session'

const route = useRoute()
const router = useRouter()

const products = ref<Product[]>([])
const quick=ref<Product|null>(null)
const paused=ref(false)
function shiftHero(direction:number){
 const n=heroSpotlights.value.length
 if(n){activeIndex.value=(activeIndex.value+n+direction)%n;paused.value=true}
}
let startX=0,startY=0
function startSwipe(e:TouchEvent){startX=e.touches[0].clientX;startY=e.touches[0].clientY}
function endSwipe(e:TouchEvent){
 const dx=e.changedTouches[0].clientX-startX,dy=e.changedTouches[0].clientY-startY
 if(Math.abs(dx)>46&&Math.abs(dx)>Math.abs(dy)*1.8)shiftHero(dx>0?-1:1)
}
const visibleCount=ref(20)
const visibleProducts=computed(()=>products.value.slice(0,visibleCount.value))
function showMore(){
  visibleCount.value+=20
  history.replaceState({...history.state,catalogSize:visibleCount.value},'')
}
const collections=computed(()=>['随行运动水杯','桌面蓝牙音箱','彩色负片 400','山系搪瓷杯','轻量速干短袖','黑胶唱机','可变减光镜','暖光营地灯'].map((name,i)=>{
  const item=products.value.find(p=>p.coverImage==='/mall/images/collection-'+i+'.svg')
  return {name,img:item?.coverImage}
}).filter(t=>t.img&&t.name))
const loading = ref(true)
const errorMsg = ref('')

const category = ref<string>('all')
const keyword = ref<string>('')
const sort = ref<string>('default')
const minPrice = ref<string>('')
const maxPrice = ref<string>('')
const priceOpen = ref(false)
const inStockOnly = ref<boolean>(false)

const categories = [
  { key: 'all', label: '全部严选' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学音频' },
  { key: 'camera', label: '影像摄影' },
  { key: 'outdoor', label: '山野露营' }
]

const pricePresets = [
  { label: '不限', min: '', max: '' },
  { label: '¥1000内', min: '', max: '1000' },
  { label: '¥1000–3000', min: '1000', max: '3000' },
  { label: '¥3000+', min: '3000', max: '' }
]

// Use current product data so price changes and delisting reach the featured area.
const spotlightConfig = [
  {id:1,shortLabel:'疾风跑鞋',tag:'运动竞速 · 旗舰碳板'},
  {id:2,shortLabel:'QuietMax',tag:'旗舰声学 · 深度静界'},
  {id:3,shortLabel:'Alpha-7R',tag:'专业影像 · 高像素全画幅'},
  {id:4,shortLabel:'AirDome 2',tag:'轻量化山野 · 高山营地'}
]
const heroSpotlights = computed(() => spotlightConfig.flatMap(config => {
  const p=products.value.find(x=>x.id===config.id && x.status==='ON_SALE' && x.stock>0)
  return p ? [{...p,...config,sub:p.subtitle,img:p.coverImage,origPrice:p.originalPrice}] : []
}))
const activeIndex = ref(0)
const activeHero = computed(() => heroSpotlights.value[activeIndex.value] || heroSpotlights.value[0])
const hovering = ref(false)
const recentAvailable = computed(() =>
  session.recentHistory.filter((h) => h.available).slice(0, 6)
)
const hasActiveFilters = computed(
  () =>
    category.value !== 'all' ||
    !!keyword.value ||
    minPrice.value!=='' ||
    maxPrice.value!=='' ||
    sort.value !== 'default' ||
    inStockOnly.value
)

const invalidPrice=computed(()=>{
  if([minPrice.value,maxPrice.value].some(x=>String(x)!==''&&!/^\d{1,8}(\.\d{1,2})?$/.test(String(x))))return '请填写非负价格，最多保留两位小数'
  if(minPrice.value!==''&&maxPrice.value!==''&&Number(minPrice.value)>Number(maxPrice.value))return '最低价不能高于最高价'
  return ''
})
const chips=computed(()=>{
  const result:{key:string,label:string,clear:()=>void}[]=[]
  if(keyword.value)result.push({key:'query',label:'搜索 · '+keyword.value,clear:()=>{keyword.value=''}})
  if(category.value!=='all')result.push({key:'category',label:CATEGORY_LABELS[category.value]||category.value,clear:()=>{category.value='all'}})
  if((minPrice.value!==''||maxPrice.value!=='')&&!invalidPrice.value)result.push({key:'price',label:'¥'+(minPrice.value||'0')+' — '+(maxPrice.value!==''?'¥'+maxPrice.value:'不限'),clear:()=>{minPrice.value='';maxPrice.value=''}})
  if(inStockOnly.value)result.push({key:'stock',label:'有现货',clear:()=>{inStockOnly.value=false}})
  return result
})
function syncFilters() {
  if(invalidPrice.value){priceOpen.value=true;return}
  const query:Record<string,string>={}
  if(keyword.value)query.q=keyword.value
  if(category.value!=='all')query.category=category.value
  if(sort.value!=='default')query.sort=sort.value
  if(minPrice.value!=='')query.min=String(minPrice.value)
  if(maxPrice.value!=='')query.max=String(maxPrice.value)
  if(inStockOnly.value)query.stock='1'
  void router.replace({path:'/',query})
}
let requestId = 0
async function loadProducts() {
  const current = ++requestId
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await api.listProducts({
      category: category.value,
      q: keyword.value,
      sort: sort.value,
      minPrice: minPrice.value,
      maxPrice: maxPrice.value,
      inStock: inStockOnly.value ? 'true' : undefined
    })
    if(current===requestId)products.value = res.items
  } catch (e: any) {
    if(current===requestId)errorMsg.value = e.message || '加载商品列表失败'
  } finally {
    if(current===requestId)loading.value = false
  }
}

function selectCategory(key: string) {
  category.value = key
  syncFilters()
}

function applyPricePreset(min: string, max: string) {
  minPrice.value = min
  maxPrice.value = max
  syncFilters()
}

function toggleInStock() {
  inStockOnly.value = !inStockOnly.value
  syncFilters()
}

function resetFilters() {
  category.value = 'all'
  keyword.value = ''
  sort.value = 'default'
  minPrice.value = ''
  maxPrice.value = ''
  inStockOnly.value = false
  priceOpen.value=false
  syncFilters()
}

async function handleToggleFav(p: Product, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录后再收藏商品', 'info')
    return
  }
  try {
    const res = await api.toggleFavorite(p.id)
    p.favorited = res.favorited
    if (res.favorited) {
      notify(`已收藏「${p.title}」`, 'success')
      reportBehaviorIfAllowed(p.id, p.category, 'FAVORITE')
    } else {
      notify('已取消收藏', 'info')
    }
  } catch (err: any) {
    notify(err.message || '收藏失败', 'error')
  }
}

async function handleQuickCart(p: Product, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  if (p.status !== 'ON_SALE' || p.stock <= 0) {
    notify(p.status !== 'ON_SALE' ? '该商品已下架' : '该商品暂时缺货', 'info')
    return
  }
  if(p.specsJson?.includes('"options"')){
    try{
      const groups=JSON.parse(p.specsJson)
      if(groups.length&&groups.every((g:any)=>Array.isArray(g.values)&&g.values.length)){quick.value=p;return}
    }catch{}
    await router.push('/product/'+p.id);return
  }
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录后加入购物袋', 'info')
    return
  }
  try {
    await api.addToCart(p.id, '标准款', 1)
    await refreshCart()
    notify(`已加入购物袋：${p.title}`, 'success')
    reportBehaviorIfAllowed(p.id, p.category, 'ADD_CART')
  } catch (err: any) {
    notify(err.message || '加入失败', 'error')
  }
}

function handleToggleCompare(p: Pick<Product, 'id' | 'title' | 'coverImage' | 'price' | 'category'>, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  toggleCompareItem({
    id: p.id,
    title: p.title,
    coverImage: p.coverImage,
    price: p.price,
    category: p.category
  })
}

function handleHistoryCompare(h: HistoryItem, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  toggleCompareItem({
    id: h.id,
    title: h.title,
    coverImage: h.image,
    price: h.price ?? null,
    category: h.category
  })
}

function priceDeltaText(h: HistoryItem): { label: string; kind: 'drop' | 'rise' } | null {
  if (h.price == null || h.lastPrice == null) return null
  const diff = Number((h.price - h.lastPrice).toFixed(2))
  if (diff < 0) return { label: `降 ¥${Math.abs(diff).toLocaleString('zh-CN')}`, kind: 'drop' }
  if (diff > 0) return { label: `涨 ¥${diff.toLocaleString('zh-CN')}`, kind: 'rise' }
  return null
}

function discountLabel(p: Product): string {
  if (!p.originalPriceCents || p.originalPriceCents <= p.priceCents) return ''
  const off = Math.round(((p.originalPriceCents - p.priceCents) / p.originalPriceCents) * 100)
  return off >= 5 ? `省 ${off}%` : ''
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

watch(
  () => route.fullPath,
  () => {
    if(route.name!=='home')return
    quick.value=null
    visibleCount.value=Number(history.state?.catalogSize)||20
    const q=route.query
    keyword.value = typeof q.q === 'string' ? q.q : ''
    category.value = categories.find(c => c.key === q.category)?.key || 'all'
    sort.value = ['popular','rating','price_asc','price_desc','newest'].find(v=>v===q.sort)||'default'
    const price=(x:unknown)=>typeof x==='string' && /^\d{1,8}(\.\d{1,2})?$/.test(x)?x:''
    minPrice.value=price(q.min)
    maxPrice.value=price(q.max)
    inStockOnly.value=q.stock==='1'
    activeIndex.value=0
    loadProducts()
  },
  { immediate: true }
)

watch(
  () => session.me.id,
  () => {
    quick.value=null
    if (session.loaded) loadProducts()
  }
)

let heroTimer: number | null = null
onMounted(() => {
  heroTimer = window.setInterval(() => {
    if (!paused.value && !quick.value && !document.hidden && !hovering.value && heroSpotlights.value.length && !document.querySelector('.hero-stage:focus-within') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      activeIndex.value = (activeIndex.value + 1) % heroSpotlights.value.length
  }, 6000)
})
onBeforeUnmount(() => {
  if (heroTimer !== null) clearInterval(heroTimer)
})
</script>

<template>
  <div class="home-page">
    <QuickBuy v-if="quick" :product="quick" @close="quick=null"/>
    <!-- Boutique Editorial Flagship Hero (compact on mobile so products remain in first screen) -->
    <section v-if="!hasActiveFilters && activeHero" class="hero-wrap" @mouseenter="hovering=true" @mouseleave="hovering=false">
      <div class="container">
        <div class="hero-stage" @keydown.left.prevent="shiftHero(-1)" @keydown.right.prevent="shiftHero(1)">
          <button class="pause-cover" type="button" v-if="heroSpotlights.length>1" :aria-label="paused?'继续轮播':'暂停轮播'" @click="paused=!paused">{{paused?'▶':'Ⅱ'}}</button>
          <div class="hero-copy">
            <span class="hero-kicker">{{ activeHero.tag }}</span>
            <h1>{{ activeHero.title }}</h1>
            <p class="hero-sub">{{ activeHero.sub }}</p>

            <div class="hero-price-row">
              <strong class="hero-price num">¥{{ activeHero.price.toLocaleString('zh-CN') }}</strong>
              <span v-if="activeHero.origPrice>activeHero.price" class="hero-orig num">¥{{ activeHero.origPrice.toLocaleString('zh-CN') }}</span>
            </div>

            <div class="hero-cta">
              <router-link :to="`/product/${activeHero.id}`" class="btn btn-accent btn-sm">
                <span>探索旗舰详情</span>
                <Icon name="arrow-right" :size="14" />
              </router-link>
              <button
                type="button"
                class="btn btn-hero-ghost btn-sm"
                @click="
                  toggleCompareItem({
                    id: activeHero.id,
                    title: activeHero.title,
                    coverImage: activeHero.img,
                    price: activeHero.price,
                    category: activeHero.category
                  })
                "
              >
                <Icon :name="isInCompare(activeHero.id) ? 'check' : 'compare'" :size="14" />
                <span>{{ isInCompare(activeHero.id) ? '已在对比栏' : '加入对比' }}</span>
              </button>
            </div>

            <div class="hero-switcher" role="tablist" aria-label="精选轮播切换">
              <button
                v-for="(item, idx) in heroSpotlights"
                :key="item.id"
                type="button"
                :class="['sw-item', { active: idx === activeIndex }]"
                :aria-selected="idx === activeIndex"
                @click="activeIndex = idx;paused=true"
              >
                <span class="sw-idx num">0{{ idx + 1 }}</span>
                <span class="sw-label">{{ item.shortLabel }}</span>
              </button>
            </div>
          </div>

          <router-link :to="`/product/${activeHero.id}`" class="hero-visual" @touchstart.passive="startSwipe" @touchend.passive="endSwipe">
            <img :src="activeHero.img" :alt="activeHero.title" class="hero-img" @error="onImgError" />
            <div class="hero-vignette"></div>
          </router-link>
        </div>
      </div>
    </section>

    <div v-if="!hasActiveFilters" class="container">
      <RecommendationEntry />
    </div>

    <!-- Recently Viewed Revisit Shelf (supports price, lastPrice delta & visits count) -->
    <section v-if="recentAvailable.length > 0 && !keyword" class="container recent-sec">
      <div class="recent-head">
        <h2>
          <Icon name="clock" :size="15" />
          <span>最近看过 · 价格与回访追踪</span>
        </h2>
        <router-link to="/history" class="recent-more">查看全部足迹 →</router-link>
      </div>
      <div class="recent-strip">
        <router-link
          v-for="h in recentAvailable"
          :key="`${h.id}-${h.visitedAt}`"
          :to="`/product/${h.id}`"
          class="recent-card card"
        >
          <img :src="h.image" :alt="h.title" class="rc-img" @error="onImgError" />
          <div class="rc-info">
            <div class="rc-title">{{ h.title }}</div>
            <div class="rc-meta">
              <strong v-if="h.price != null" class="rc-price num">¥{{ h.price.toLocaleString('zh-CN') }}</strong>
              <span
                v-if="priceDeltaText(h)"
                :class="['rc-delta', priceDeltaText(h)?.kind]"
              >
                {{ priceDeltaText(h)?.label }}
              </span>
              <span v-else-if="h.visits && h.visits > 1" class="rc-visits num">看过 {{ h.visits }} 次</span>
              <span v-else class="rc-time">{{ h.visitedAt.slice(5, 16) }}</span>
            </div>
          </div>
          <button
            type="button"
            :class="['rc-cmp', { active: isInCompare(h.id) }]"
            :title="isInCompare(h.id) ? '移出对比' : '加入对比'"
            :aria-label="isInCompare(h.id) ? '移出对比' : '加入对比'"
            @click="handleHistoryCompare(h, $event)"
          >
            <Icon :name="isInCompare(h.id) ? 'check' : 'compare'" :size="13" />
          </button>
        </router-link>
      </div>
    </section>

    <!-- Curated Filter & Sort Bar -->
    <section class="container filter-section">
      <div class="filter-bar card">
        <div class="cat-pills" role="tablist" aria-label="商品分类">
          <button
            v-for="c in categories"
            :key="c.key"
            type="button"
            :class="['cat-pill', { active: category === c.key }]"
            :aria-selected="category === c.key"
            @click="selectCategory(c.key)"
          >
            {{ c.label }}
          </button>
        </div>

        <div class="filter-controls" :class="{ 'price-open': priceOpen }">
          <button type="button" class="price-toggle stock-pill" :class="{ active: minPrice || maxPrice }" :aria-expanded="priceOpen" @click="priceOpen = !priceOpen">
            {{ minPrice || maxPrice ? '价格已筛选' : '价格' }} {{ priceOpen ? '−' : '＋' }}
          </button>
          <div class="preset-chips">
            <button
              v-for="pr in pricePresets"
              :key="pr.label"
              type="button"
              :class="['pr-chip', { active: minPrice === pr.min && maxPrice === pr.max }]"
              @click="applyPricePreset(pr.min, pr.max)"
            >
              {{ pr.label }}
            </button>
          </div>

          <div class="price-group">
            <input
              v-model="minPrice"
              type="number"
              min="0"
              class="mini-input" step="0.01" inputmode="decimal" :aria-invalid="!!invalidPrice" @keydown.enter.prevent="syncFilters"
              placeholder="最低价"
              aria-label="最低价"
              @change="syncFilters"
            />
            <span class="dash">–</span>
            <input
              v-model="maxPrice"
              type="number"
              min="0"
              class="mini-input" step="0.01" inputmode="decimal" :aria-invalid="!!invalidPrice" @keydown.enter.prevent="syncFilters"
              placeholder="最高价"
              aria-label="最高价"
              @change="syncFilters"
            />
          </div>

          <button
            type="button"
            :class="['stock-pill', { active: inStockOnly }]"
            @click="toggleInStock"
          >
            <Icon v-if="inStockOnly" name="check" :size="12" />
            <span>仅看现货</span>
          </button>

          <select v-model="sort" class="sort-select" aria-label="排序方式" @change="syncFilters">
            <option value="default">综合推荐</option>
            <option value="popular">销量优先</option>
            <option value="rating">好评优先</option>
            <option value="price_asc">价格从低到高</option>
            <option value="price_desc">价格从高到低</option>
            <option value="newest">最新上架</option>
          </select>

          <button v-if="hasActiveFilters" type="button" class="btn btn-ghost btn-sm" @click="resetFilters">
            重置
          </button>
        </div>
      </div>

      <div class="filter-note" role="alert" v-if="invalidPrice">
        {{invalidPrice}}
        <button v-if="invalidPrice==='最低价不能高于最高价'" @click="applyPricePreset(String(maxPrice),String(minPrice))">交换价格</button>
        <button @click="applyPricePreset('','')">清空价格</button>
      </div>
      <div class="choice-chips" v-if="chips.length&&!invalidPrice" aria-label="已选条件">
        <button v-for="chip in chips" :key="chip.key" :aria-label="'移除条件 '+chip.label" @click="chip.clear();syncFilters()">
          <span>{{chip.label}}</span><span aria-hidden="true">×</span>
        </button>
      </div>
      <nav aria-label="新品系列" class="collections" v-if="!hasActiveFilters&&collections.length">
        <strong>新品系列</strong>
        <router-link v-for="t in collections" :key="t.name" :to="{path:'/',query:{q:t.name}}">
          <img :src="t.img" alt=""/>{{t.name}}
        </router-link>
      </nav>
      <div class="result-bar" role="status">
        <span v-if="invalidPrice">修改价格后更新结果</span>
        <span v-else-if="loading">正在筛选商品…</span>
        <span v-else-if="keyword">
          关键词 “<strong>{{ keyword }}</strong>” 共找到 <strong class="num">{{ products.length }}</strong> 件严选商品
        </span>
        <span v-else>
          {{ CATEGORY_LABELS[category] || '全部严选' }} · 共 <strong class="num">{{ products.length }}</strong> 件在售商品
          <span v-if="inStockOnly">（仅显示有货）</span>
        </span>
        <span class="tip-compare">点击卡片「对比」可任选 2–4 件参数横评</span>
      </div>
    </section>

    <!-- Product Grid -->
    <section class="container grid-section">
      <div v-if="loading" class="prod-grid">
        <div v-for="n in 8" :key="n" class="skeleton-card card"></div>
      </div>

      <div v-else-if="errorMsg" class="empty-card card">
        <span class="empty-ico"><Icon name="alert" :size="26" /></span>
        <h3>商品加载遇到问题</h3>
        <p>{{ errorMsg }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="loadProducts">
          <Icon name="refresh" :size="14" /> 重新加载
        </button>
      </div>

      <div v-else-if="products.length === 0" class="empty-card card">
        <span class="empty-ico"><Icon name="search" :size="26" /></span>
        <h3>未找到符合条件的商品</h3>
        <p>可尝试更换搜索词、放宽价格区间或查看全部严选品类</p>
        <button type="button" class="btn btn-primary btn-sm" @click="resetFilters">查看全部商品</button>
      </div>

      <div v-else class="prod-grid" data-products-ready>
        <router-link
          v-for="(p, i) in visibleProducts"
          :key="p.id"
          :to="`/product/${p.id}`"
          class="prod-card card"
        >
          <div class="img-box">
            <img :src="p.coverImage" :alt="p.title" :loading="i < 4 ? 'eager' : 'lazy'" class="prod-img" @error="onImgError" />
            <span :class="['badge cat-badge', `badge-${p.category}`]">
              {{ CATEGORY_LABELS[p.category] || p.category }}
            </span>
            <div class="img-bottom-tags">
              <span v-if="discountLabel(p)" class="sale-tag">{{ discountLabel(p) }}</span>
              <span v-if="p.stock <= 0" class="stock-tag out">暂时缺货</span>
              <span v-else-if="p.stock <= 50" class="stock-tag low">仅剩 {{ p.stock }} 件</span>
            </div>
            <button
              type="button"
              :class="['fav-btn', { active: p.favorited }]"
              :aria-label="p.favorited ? '取消收藏' : '收藏商品'"
              :title="p.favorited ? '取消收藏' : '收藏商品'"
              @click="handleToggleFav(p, $event)"
            >
              <Icon :name="p.favorited ? 'heart-fill' : 'heart'" :size="15" />
            </button>
          </div>

          <div class="prod-body">
            <div class="meta-top">
              <span class="rating-mini num">
                <Icon name="star" :size="12" class="star-ico" />
                {{ p.rating.toFixed(1) }}
              </span>
              <span class="sales-mini num">已售 {{ p.salesCount }}</span>
            </div>

            <h3 class="prod-title">{{ p.title }}</h3>
            <p class="prod-sub">{{ p.subtitle }}</p>

            <div class="prod-tags">
              <span v-for="t in p.tagList.slice(0, 3)" :key="t" class="tag-chip">{{ t }}</span>
            </div>

            <div class="prod-foot">
              <div class="price-col">
                <span class="price-now num">¥{{ p.price.toLocaleString('zh-CN') }}</span>
                <span v-if="p.originalPrice > p.price" class="price-orig num">
                  ¥{{ p.originalPrice.toLocaleString('zh-CN') }}
                </span>
              </div>

              <div class="card-acts">
                <button
                  type="button"
                  :class="['compare-add', { active: isInCompare(p.id) }]"
                  :title="isInCompare(p.id) ? '点击移出对比栏' : '加入商品对比（2-4件）'"
                  @click="handleToggleCompare(p, $event)"
                >
                  <Icon :name="isInCompare(p.id) ? 'check' : 'compare'" :size="12" />
                  <span>{{ isInCompare(p.id) ? '已加对比' : '对比' }}</span>
                </button>
                <button
                  type="button"
                  class="bag-mini"
                  :disabled="p.stock <= 0"
                  :title="p.specsJson?.includes('options')?'选择商品规格':'加入购物袋'"
                  @click="handleQuickCart(p, $event)"
                >
                  <Icon name="plus" :size="12" />
                  <span>{{ p.stock <= 0 ? '缺货' : p.specsJson?.includes('options')?'选规格':'加购' }}</span>
                </button>
              </div>
            </div>
          </div>
        </router-link>
      </div>
      <div v-if="!loading&&!errorMsg&&products.length>visibleCount" class="more-items">
        <progress :value="visibleCount" :max="products.length"/>
        <span>已浏览 {{visibleCount}} / {{products.length}} 件商品</span>
        <button type="button" class="btn btn-outline" @click="showMore">再看 {{Math.min(20,products.length-visibleCount)}} 件</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.collections{display:flex;align-items:center;gap:20px;overflow:auto;padding:14px 0 2px;white-space:nowrap;font-size:13px;scrollbar-width:thin;scroll-snap-type:x proximity}
.collections strong,.collections a{flex:none;scroll-snap-align:start}.collections a{display:flex;align-items:center;gap:7px;color:var(--ink-2);scroll-snap-align:start}
.collections a:hover{color:var(--accent)}.collections img{flex:none;width:38px;height:38px;border-radius:50%;object-fit:cover}
.more-items{display:grid;gap:12px;justify-items:center;color:var(--ink-2);padding:32px 0;font-size:13px}
.more-items progress{width:160px;height:4px;accent-color:var(--ink)}
.hero-wrap { padding: 18px 0 8px; }
.hero-stage {
  display: grid;
  grid-template-columns: 1.08fr 1fr;
  background: #141517;
  color: #fff;
  border-radius: 22px;
  overflow: hidden;
  box-shadow: var(--shadow-md);
  min-height: 292px;
}
.hero-copy {
  padding: 28px 34px 22px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: radial-gradient(circle at 12% 18%, rgba(217, 45, 32, 0.2) 0%, #141517 58%);
}
.hero-kicker {
  display: inline-block;
  align-self: flex-start;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #fda4af;
  background: rgba(217, 45, 32, 0.18);
  border: 1px solid rgba(253, 164, 175, 0.22);
  padding: 3px 10px;
  border-radius: 999px;
  margin-bottom: 12px;
}
.hero-copy h1 {
  font-size: clamp(22px, 2.5vw, 31px);
  line-height: 1.2;
  letter-spacing: -0.02em;
  font-weight: 800;
  color: #fff;
}
.hero-sub {
  margin-top: 9px;
  font-size: 13.5px;
  color: rgba(255, 255, 255, 0.72);
  line-height: 1.5;
}
.hero-price-row {
  margin-top: 16px;
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.hero-price { font-size: 26px; font-weight: 800; color: #fff; letter-spacing: -0.02em; }
.hero-orig { font-size: 13.5px; color: rgba(255, 255, 255, 0.45); text-decoration: line-through; }
.hero-cta {
  margin-top: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.btn-hero-ghost {
  background: rgba(255, 255, 255, 0.09);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #fff;
}
.btn-hero-ghost:hover { background: rgba(255, 255, 255, 0.18); }

.hero-switcher {
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.sw-item {
  border: 1px solid transparent;
  background: rgba(255, 255, 255, 0.04);
  padding: 7px 9px;
  border-radius: 10px;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  color: rgba(255, 255, 255, 0.65);
  transition: all 0.16s;
}
.sw-item:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.sw-item.active { background: #fff; color: var(--ink); }
.sw-idx { font-size: 10.5px; font-weight: 700; opacity: 0.6; }
.sw-label { font-size: 12px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.hero-visual {
  position: relative;
  overflow: hidden;
  background: #1c1e22;
  min-height: 292px;
}
.hero-img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.55s ease; }
.hero-visual:hover .hero-img { transform: scale(1.03); }
.hero-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(90deg, rgba(20, 21, 23, 0.45) 0%, transparent 24%);
}

/* Recently Viewed Strip */
.recent-sec { margin-top: 18px; }
.recent-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.recent-head h2 { display: flex; align-items: center; gap: 6px; font-size: 14.5px; font-weight: 800; }
.recent-more { font-size: 12.5px; font-weight: 600; color: var(--ink-2); }
.recent-more:hover { color: var(--accent); }
.recent-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.recent-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  transition: border-color 0.15s, transform 0.15s;
}
.recent-card:hover { border-color: var(--ink); transform: translateY(-1px); }
.rc-img { width: 52px; height: 52px; border-radius: 9px; object-fit: cover; flex-shrink: 0; background: var(--surface-soft); }
.rc-info { min-width: 0; flex: 1; }
.rc-title { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-meta { display: flex; align-items: center; gap: 6px; margin-top: 3px; flex-wrap: wrap; }
.rc-price { font-size: 12.5px; color: var(--accent); }
.rc-delta { font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 5px; }
.rc-delta.drop { background: var(--emerald-soft); color: var(--emerald); }
.rc-delta.rise { background: var(--amber-soft); color: var(--amber); }
.rc-visits { font-size: 11px; color: var(--ink-2); background: var(--surface-soft); padding: 1px 6px; border-radius: 5px; }
.rc-time { font-size: 11px; color: var(--ink-3); }
.rc-cmp {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}
.rc-cmp:hover { border-color: var(--ink); color: var(--ink); }
.rc-cmp.active { background: var(--ink); border-color: var(--ink); color: #fff; }

/* Filter Bar */
.filter-section { margin-top: 18px; }
.filter-bar {
  padding: 13px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.cat-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.cat-pill {
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s;
}
.cat-pill:hover { border-color: var(--ink); color: var(--ink); }
.cat-pill.active { background: var(--ink); color: #fff; border-color: var(--ink); }

.filter-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.preset-chips { display: flex; gap: 4px; flex-wrap: wrap; }
.pr-chip {
  border: 1px solid transparent;
  background: var(--surface-soft);
  color: var(--ink-2);
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.pr-chip.active { background: #fff; color: var(--ink); border-color: var(--ink); }
.price-group { display: flex; align-items: center; gap: 5px; }
.mini-input {
  width: 74px;
  padding: 6px 8px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  font-size: 12.5px;
  outline: none;
}
.mini-input:focus { border-color: var(--ink); }
.dash { color: var(--ink-3); }
.stock-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.stock-pill.active { background: var(--emerald-soft); border-color: var(--emerald); color: var(--emerald); }
.sort-select {
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}
.result-bar {
  margin-top: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--ink-3);
}
.result-bar strong { color: var(--ink); }
.tip-compare { font-size: 12px; color: var(--ink-3); }

/* Product Grid */
.grid-section { margin-top: 14px; }
.prod-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
}
.skeleton-card {
  height: 360px;
  background: linear-gradient(90deg, #efede8 25%, #e5e2db 50%, #efede8 75%);
  background-size: 200% 100%;
  animation: shimmer 1.2s infinite;
}
@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.empty-card {
  padding: 56px 20px;
  text-align: center;
  color: var(--ink-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.empty-ico {
  width: 58px;
  height: 58px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-3);
  display: grid;
  place-items: center;
}
.empty-card h3 { font-size: 16px; color: var(--ink); }
.empty-card p { font-size: 13px; color: var(--ink-3); }

.prod-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}
.prod-card:hover {
  transform: translateY(-4px);
  box-shadow: var(--shadow-md);
  border-color: var(--border-strong);
}
.img-box {
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--surface-soft);
  overflow: hidden;
}
.prod-img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.4s ease; }
.prod-card:hover .prod-img { transform: scale(1.045); }
.cat-badge { position: absolute; left: 10px; top: 10px; }
.img-bottom-tags {
  position: absolute;
  left: 10px;
  bottom: 10px;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.sale-tag {
  background: rgba(20, 21, 23, 0.86);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 6px;
}
.stock-tag {
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
}
.stock-tag.low { background: rgba(255, 251, 235, 0.94); color: var(--amber); }
.stock-tag.out { background: rgba(254, 242, 242, 0.94); color: var(--accent); }
.fav-btn {
  position: absolute;
  right: 10px;
  top: 10px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(20, 21, 23, 0.06);
  background: rgba(255, 255, 255, 0.94);
  color: var(--ink-2);
  cursor: pointer;
  display: grid;
  place-items: center;
  box-shadow: var(--shadow-sm);
  transition: transform 0.15s ease, color 0.15s ease;
}
.fav-btn:hover { transform: scale(1.08); }
.fav-btn.active { color: var(--accent); }

.prod-body {
  padding: 13px 14px 14px;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.meta-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  color: var(--ink-3);
  margin-bottom: 5px;
}
.rating-mini { display: inline-flex; align-items: center; gap: 3px; font-weight: 700; color: var(--ink-2); }
.star-ico { color: #f59e0b; }
.prod-title {
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.38;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.prod-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.prod-tags { margin-top: 9px; display: flex; flex-wrap: wrap; gap: 5px; }
.tag-chip {
  font-size: 11px;
  color: var(--ink-2);
  background: var(--surface-soft);
  padding: 2px 7px;
  border-radius: 5px;
}
.prod-foot {
  margin-top: auto;
  padding-top: 12px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
}
.price-col { display: flex; flex-direction: column; line-height: 1.15; }
.price-now { font-size: 18.5px; font-weight: 800; color: var(--accent); letter-spacing: -0.02em; }
.price-orig { font-size: 11.5px; color: var(--ink-3); text-decoration: line-through; margin-top: 2px; }

.card-acts { display: flex; align-items: center; gap: 5px; }
.compare-add {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 5px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink-2);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.compare-add:hover { border-color: var(--ink); color: var(--ink); }
.compare-add.active { background: var(--ink); border-color: var(--ink); color: #fff; }
.bag-mini {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--ink);
  background: var(--ink);
  color: #fff;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}
.bag-mini:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); }
.bag-mini:disabled { opacity: 0.45; cursor: not-allowed; }

@media (max-width: 1120px) {
  .prod-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .recent-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 820px) {
  .hero-stage { grid-template-columns: 1fr; min-height: 0; }
  .hero-visual { order: -1; min-height: 176px; max-height: 205px; }
  .hero-copy { padding: 16px 18px 14px; }
  .hero-sub { display: none; }
  .hero-switcher { margin-top: 12px; padding-top: 10px; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
  .sw-idx { display: none; }
  .sw-item { justify-content: center; padding: 6px 4px; }
  .prod-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .tip-compare { display: none; }
}
@media (max-width: 520px) {
  .hero-wrap { padding: 10px 0 4px; }
  .hero-visual { min-height: 150px; max-height: 168px; }
  .hero-copy h1 { font-size: 19px; }
  .hero-price { font-size: 21px; }
  .recent-strip { grid-template-columns: 1fr; }

}
.price-toggle{display:none}
@media(min-width:821px){
  .hero-visual img{position:absolute;inset:0}
  .hero-stage{min-height:360px}
  .sw-item{min-width:0}
  .hero-copy h1{font-size:clamp(25px,2.65vw,38px);text-wrap:balance}
  .hero-cta .btn{font-size:14px;padding:11px 20px}
}
@media(max-width:820px){
  .filter-section{margin-top:10px}
  .filter-bar{padding:10px;gap:9px}
  .cat-pills{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;white-space:nowrap;max-width:100%}
  .cat-pill{padding:7px 10px;font-size:12px}
  .price-toggle{display:inline-flex}
  .filter-controls{width:100%;gap:6px}
  .filter-controls:not(.price-open) :is(.price-group,.preset-chips){display:none}
  .preset-chips,.price-group{order:2;width:100%}
  .mini-input{flex:1;min-width:0}
  .sort-select{margin-left:auto;width:102px;padding:6px;font-size:12px}
  .filter-controls .stock-pill{padding:7px 9px}
  .filter-controls .btn{padding:6px}
}
@media(max-width:540px){
  .hero-kicker{display:none}
  .hero-copy{padding:14px 15px 12px}
  .prod-grid{gap:10px}
  .prod-body{padding:10px}
  .prod-card .prod-sub,.prod-card .prod-tags{display:none}
  .prod-title{font-size:14px}
  .prod-foot{padding-top:8px;flex-direction:column;align-items:stretch}
  .price-col{flex-direction:row;gap:5px;align-items:baseline}
  .card-acts button{flex:1;padding:8px 0;justify-content:center;white-space:nowrap}
  .card-acts button.active svg{display:none}
  .cat-badge{top:6px;left:6px}
}
@media(max-width:355px){.card-acts button svg{display:none}.hero-copy h1{font-size:17px}.prod-body{padding:7px}}
.choice-chips,.filter-note{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0 0;font-size:13px}
.choice-chips button,.filter-note button{display:inline-flex;align-items:center;gap:9px;max-width:100%;background:#fff;border:1px solid #d7d5cf;border-radius:20px;color:var(--ink);padding:6px 12px;min-height:33px}
.choice-chips button:hover,.choice-chips button:focus-visible{background:#1a1c1d;color:#fff}
.choice-chips span:first-child{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:45vw}
.filter-note{padding:12px 16px;border-radius:12px;background:#fff2ea;color:#963711}
.mini-input[aria-invalid=true]{border-color:#c54324}
@media(max-width:600px){.choice-chips{flex-wrap:nowrap;overflow:auto;scrollbar-width:none}.choice-chips button{flex-shrink:0;min-height:36px}}
.hero-stage{position:relative}.pause-cover{position:absolute;right:16px;top:16px;z-index:3;display:grid;place-content:center;width:36px;height:36px;border:1px solid #fff7;background:#14141691;color:#fff;border-radius:50%;font-weight:700;backdrop-filter:blur(8px)}.pause-cover:hover{background:#141416dc}.hero-visual{touch-action:pan-y pinch-zoom}
@media(max-width:600px){.pause-cover{right:10px;top:10px}.prod-card .prod-foot{gap:6px}.prod-card .card-acts button{min-height:36px}.prod-card .fav-btn{width:34px;height:34px}}
</style>
