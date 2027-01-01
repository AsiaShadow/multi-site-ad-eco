<script setup lang="ts">
import {guestView} from '../../../../common/privacy'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from '../components/Icon.vue'
import RecommendationEntry from '../components/RecommendationEntry.vue'
import { noteProductVisit } from '../stores/recommendation'
import {
  compareStore,
  isInCompare,
  openComparePanel,
  toggleCompareItem
} from '../stores/compare'
import {
  notify,
  openPrivacyPanel,
  recordProductHistoryVisit,
  refreshCart,
  reportBehaviorIfAllowed,
  session
} from '../stores/session'

interface SpecGroup {
  name: string
  values: string[]
  options?: {stock:number;extra:number}[]
}

const route = useRoute()
const product = ref<Product | null>(null)
const loading = ref(true)
const errorMsg = ref('')
const activeImg = ref('')
const selectedSpecs = ref<Record<string, string>>({})
const quantity = ref(1)
const fromAdNotice = ref('')
const reportedViewForId = ref<number>(0)
let recentProductId = 0
let viewAccount = 0
let loadGeneration = 0
let recordedId = 0
const similarRef = ref<HTMLElement | null>(null)
let historyTimer: number | null = null

function clearHistoryTimer() {
  if (historyTimer !== null) {
    clearTimeout(historyTimer)
    historyTimer = null
  }
}

function scheduleHistoryRecord(productId: number) {
  clearHistoryTimer()
  if (session.me.id <= 0 || session.historyPaused || recordedId===productId) return
  historyTimer = window.setTimeout(() => {
    if (document.visibilityState === 'visible' && session.me.id > 0 && !session.historyPaused) {
      recordedId=productId
      recordProductHistoryVisit(productId)
    }
  }, 2000)
}

const gallery = computed<string[]>(() => {
  if (!product.value) return []
  try {
    const arr = JSON.parse(product.value.galleryJson || '[]')
    if (Array.isArray(arr) && arr.length > 0) return arr
  } catch {
    // fallback
  }
  return [product.value.coverImage]
})

const specs = computed<SpecGroup[]>(() => {
  if (!product.value) return []
  try {
    const arr = JSON.parse(product.value.specsJson || '[]')
    if (Array.isArray(arr)) return arr
  } catch {
    // fallback
  }
  return []
})

const chosenSpecLabel = computed(() =>
  Object.entries(selectedSpecs.value)
    .map(([k, v]) => `${k}:${v}`)
    .join(' / ')
)

const option=computed(()=>{
  const g=specs.value[0]
  return g?.options?.[g.values.indexOf(selectedSpecs.value[g.name])]
})
const stock=computed(()=>Math.min(product.value?.stock||0,option.value?.stock??Infinity))
const extra=computed(()=>option.value?.extra??0)
const unitPrice=computed(()=>(product.value?.price||0)+extra.value)
watch(stock,n=>quantity.value=Math.max(1,Math.min(quantity.value,n)))
const stockState = computed(() => {
  const p = product.value
  if (!p) return { kind: 'ok', text: '' }
  if (p.status !== 'ON_SALE') return { kind: 'off', text: '商品已下架' }
  if (stock.value <= 0) return { kind: 'out', text: '暂时缺货 · 补货中' }
  if (stock.value <= 50) return { kind: 'low', text: `库存紧张 · 仅剩 ${stock.value} 件` }
  return { kind: 'ok', text: `现货充足 · 库存 ${stock.value} 件` }
})

const savingsAmount = computed(() => {
  const p = product.value
  if (!p || !p.originalPriceCents || p.originalPriceCents <= p.priceCents) return 0
  return Math.round((p.originalPriceCents - p.priceCents) / 100)
})

const canPurchase = computed(() => Boolean(product.value && product.value.status === 'ON_SALE' && stock.value > 0))

async function loadDetail(id: number) {
  const generation = ++loadGeneration
  clearHistoryTimer()
  loading.value = true
  errorMsg.value = ''
  fromAdNotice.value = ''
  try {
    const p = await api.getProduct(id)
    if (generation !== loadGeneration || Number(route.params.id) !== id) return
    product.value = p
    activeImg.value = p.coverImage
    selectedSpecs.value = {}
    specs.value.forEach((g) => {
      if (g.values.length > 0) selectedSpecs.value[g.name] = g.values[0]
    })
    quantity.value = 1

    const fromSite = String(route.query.from || '')
    const clickRef = String(route.query.ad_click_id || '')
    fromAdNotice.value = ''
    if (fromSite && clickRef) {
      api.recordVisit({ productId: p.id, sourceSite: fromSite, clickRef }).then(res => {
        if (product.value?.id === p.id && res.data?.recorded) fromAdNotice.value = '来自站外精选推荐直达'
      }).catch(() => {})
    }

    triggerViewBehavior()
    recordedId=0
    scheduleHistoryRecord(p.id)
  } catch (e: any) {
    if (generation === loadGeneration) errorMsg.value = e.message || '加载商品详情失败'
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

function triggerViewBehavior() {
  // The initial id=0 is only a placeholder. A fast product response must not
  // consume the one view for a signed-in shopper before /me resolves.
  if (!session.loaded || product.value?.id !== Number(route.params.id)) return
  if (!product.value || product.value.status !== 'ON_SALE') return
  if (viewAccount !== session.me.id) {
    viewAccount = session.me.id
    recentProductId = 0
    reportedViewForId.value = 0
  }
  if (recentProductId !== product.value.id) {
    recentProductId = product.value.id
    noteProductVisit(recentProductId)
  }
  if (!session.me.id && reportedViewForId.value !== product.value.id) {
    reportedViewForId.value = product.value.id
    void guestView(product.value.id)
  }
  if (session.me.linked && reportedViewForId.value !== product.value.id) {
    reportedViewForId.value = product.value.id
    reportBehaviorIfAllowed(product.value.id, product.value.category, 'VIEW')
  }
}

async function handleToggleFavorite() {
  if (!product.value) return
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录后再收藏商品', 'info')
    return
  }
  try {
    const res = await api.toggleFavorite(product.value.id)
    product.value.favorited = res.favorited
    if (res.favorited) {
      notify('已收藏该商品', 'success')
      reportBehaviorIfAllowed(product.value.id, product.value.category, 'FAVORITE')
    } else {
      notify('已取消收藏', 'info')
    }
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleAddCart() {
  if (!product.value) return
  if (!canPurchase.value) {
    notify(product.value.status !== 'ON_SALE' ? '该商品已下架' : '该商品暂时缺货', 'info')
    return
  }
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录后再加入购物袋', 'info')
    return
  }
  try {
    await api.addToCart(product.value.id, chosenSpecLabel.value || '标准规格', quantity.value)
    await refreshCart()
    session.cartOpen = true
    notify('已加入购物袋', 'success')
    reportBehaviorIfAllowed(product.value.id, product.value.category, 'ADD_CART')
  } catch (e: any) {
    notify(e.message || '加入购物袋失败', 'error')
  }
}

function handleCompareCurrent() {
  if (!product.value) return
  toggleCompareItem({
    id: product.value.id,
    title: product.value.title,
    coverImage: product.value.coverImage,
    price: product.value.price,
    category: product.value.category
  })
}

function handleCompareSimilar(sp: Product, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  toggleCompareItem({
    id: sp.id,
    title: sp.title,
    coverImage: sp.coverImage,
    price: sp.price,
    category: sp.category
  })
}

function scrollToSimilar() {
  similarRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

watch(
  () => route.params.id,
  (val) => {
    const id = Number(val)
    reportedViewForId.value = 0
    recentProductId = 0
    if (id > 0) loadDetail(id)
  },
  { immediate: true }
)

watch(
  [() => session.loaded, () => session.me.linked],
  () => {
    triggerViewBehavior()
  }
)

watch(
  () => session.me.id,
  () => {
    const id = Number(route.params.id)
    if (session.loaded && id > 0) loadDetail(id)
  }
)

function visibility(){
  if(document.hidden)clearHistoryTimer()
  else if(product.value && !loading.value)scheduleHistoryRecord(product.value.id)
}
document.addEventListener('visibilitychange',visibility)
onBeforeUnmount(()=>{loadGeneration++;clearHistoryTimer();document.removeEventListener('visibilitychange',visibility)})
</script>

<template>
  <div class="container detail-page">
    <nav class="breadcrumb" aria-label="面包屑导航">
      <router-link to="/">星选商城</router-link>
      <span>/</span>
      <span v-if="product">{{ CATEGORY_LABELS[product.category] || product.category }}</span>
      <span>/</span>
      <span class="crumb-cur">{{ product?.title || '商品详情' }}</span>
    </nav>

    <div v-if="fromAdNotice" class="return-pill">
      <Icon name="tag" :size="14" />
      <span>{{ fromAdNotice }}</span>
    </div>

    <div v-if="loading" class="card loading-box">正在加载商品详情…</div>
    <div v-else-if="errorMsg || !product" class="card loading-box">
      <Icon name="alert" :size="26" />
      <p>{{ errorMsg || '商品不存在或已移除' }}</p>
      <router-link to="/" class="btn btn-primary btn-sm">返回商城首页</router-link>
    </div>

    <template v-else>
      <!-- Off-Shelf / Out-of-Stock Prominent Banner -->
      <div v-if="product.status === 'OFF_SHELF'" class="off-banner" role="status">
        <div class="off-left">
          <Icon name="alert" :size="20" />
          <div>
            <strong>该商品当前已下架，暂不支持下单</strong>
            <p v-if="product.offShelfReason">下架说明：{{ product.offShelfReason }}</p>
            <p v-else>商品已停止销售，可优先查看下方同类在售替代款。</p>
          </div>
        </div>
        <div class="off-ops">
          <button
            v-if="product.similarProducts && product.similarProducts.length > 0"
            type="button"
            class="btn btn-primary btn-sm"
            @click="scrollToSimilar"
          >
            查看同类现货
          </button>
          <router-link to="/" class="btn btn-outline btn-sm">去逛其他严选</router-link>
        </div>
      </div>

      <div v-else-if="product.stock <= 0" class="off-banner warn" role="status">
        <div class="off-left">
          <Icon name="alert" :size="18" />
          <div>
            <strong>当前规格暂时缺货</strong>
            <p>你可以先加入收藏夹关注补货，或使用商品对比挑选下方同类现货。</p>
          </div>
        </div>
        <button
          v-if="product.similarProducts && product.similarProducts.length > 0"
          type="button"
          class="btn btn-outline btn-sm"
          @click="scrollToSimilar"
        >
          查看同类现货
        </button>
      </div>

      <section class="detail-grid card">
        <div class="gallery-col">
          <div class="main-img-wrap">
            <img :src="activeImg || product.coverImage" :alt="product.title" class="main-img" @error="onImgError" />
            <span v-if="product.status !== 'ON_SALE'" class="img-overlay-tag">已下架</span>
            <span v-else-if="gallery.length > 1" class="img-counter num">
              {{ Math.max(1, gallery.indexOf(activeImg) + 1) }} / {{ gallery.length }}
            </span>
          </div>
          <div v-if="gallery.length > 1" class="thumb-row">
            <button
              v-for="(img, idx) in gallery"
              :key="idx"
              type="button"
              :class="['thumb-btn', { active: activeImg === img }]"
              @click="activeImg = img"
            >
              <img :src="img" :alt="`${product.title} 视图 ${idx + 1}`" @error="onImgError" />
            </button>
          </div>

          <div class="promise-strip">
            <div class="promise-item">
              <Icon name="shield" :size="15" />
              <span>官方授权正品</span>
            </div>
            <div class="promise-item">
              <Icon name="check" :size="15" />
              <span>顺丰 24h 直发</span>
            </div>
            <div class="promise-item">
              <Icon name="refresh" :size="15" />
              <span>7 天无理由退换</span>
            </div>
          </div>
        </div>

        <div class="info-col">
          <div class="top-badges">
            <span :class="['badge', `badge-${product.category}`]">
              {{ CATEGORY_LABELS[product.category] || product.category }}
            </span>
            <span class="rating-pill num">
              <Icon name="star" :size="13" class="star-ico" />
              {{ product.rating.toFixed(1) }} · 已售 {{ product.salesCount }}
            </span>
            <span :class="['stock-pill-inline', stockState.kind]">{{ stockState.text }}</span>
          </div>

          <h1 class="prod-name">{{ product.title }}</h1>
          <p class="prod-subtitle">{{ option ? product.subtitle.split(' · ')[0]+' · '+selectedSpecs[specs[0].name] : product.subtitle }}</p>
          <RecommendationEntry v-if="product.status === 'ON_SALE'" compact />

          <div class="price-panel">
            <div class="price-main">
              <span class="yen">¥</span>
              <span class="amount num">{{ unitPrice.toLocaleString('zh-CN') }}</span>
              <span v-if="product.originalPrice > product.price" class="orig num">
                ¥{{ (product.originalPrice+extra).toLocaleString('zh-CN') }}
              </span>
              <span v-if="savingsAmount > 0" class="save-badge num">直降 ¥{{ savingsAmount.toLocaleString('zh-CN') }}</span>
            </div>
            <div class="stock-info">
              <span aria-live="polite">已选：<strong>{{ chosenSpecLabel || '标准规格' }}</strong> × {{ quantity }}　合计 ¥{{ (quantity*unitPrice).toLocaleString('zh-CN') }}</span>
            </div>
          </div>

          <div class="spec-list">
            <div v-for="group in specs" :key="group.name" class="spec-group">
              <div class="spec-title">{{ group.name }}</div>
              <div class="spec-values">
                <button
                  v-for="(v,k) in group.values" :disabled="group.options?.[k]?.stock===0" :aria-pressed="selectedSpecs[group.name]===v"
                  :key="v"
                  type="button"
                  :class="['spec-chip', { active: selectedSpecs[group.name] === v }]"
                  @click="selectedSpecs[group.name] = v"
                >
                  {{ v }}<small v-if="group.options?.[k]?.extra">　+¥{{ group.options[k].extra }}</small>
                </button>
              </div>
            </div>

            <div class="spec-group">
              <div class="spec-title">购买数量</div>
              <div class="qty-row">
                <div class="qty-control">
                  <button type="button" aria-label="减少数量" :disabled="quantity <= 1" @click="quantity = Math.max(1, quantity - 1)">
                    <Icon name="minus" :size="14" />
                  </button>
                  <span class="num">{{ quantity }}</span>
                  <button
                    type="button"
                    aria-label="增加数量"
                    :disabled="!canPurchase || quantity >= stock"
                    @click="quantity = Math.min(stock || 1, quantity + 1)"
                  >
                    <Icon name="plus" :size="14" />
                  </button>
                </div>
                <span class="qty-hint num">当前可购上限 {{ Math.max(0, stock) }} 件</span>
              </div>
            </div>
          </div>

          <div class="action-row">
            <button
              type="button"
              class="btn btn-accent buy-btn"
              :disabled="!canPurchase"
              @click="handleAddCart"
            >
              <Icon name="bag" :size="16" />
              <span>{{ product.status !== 'ON_SALE' ? '商品已下架' : stock <= 0 ? '暂时缺货' : '加入购物袋' }}</span>
            </button>
            <button
              type="button"
              :class="['btn fav-large', product.favorited ? 'btn-primary' : 'btn-outline']"
              @click="handleToggleFavorite"
            >
              <Icon :name="product.favorited ? 'heart-fill' : 'heart'" :size="16" />
              <span>{{ product.favorited ? '已收藏' : '收藏' }}</span>
            </button>
            <button
              type="button"
              :class="['btn compare-add detail-cmp', isInCompare(product.id) ? 'btn-primary' : 'btn-outline']"
              @click="handleCompareCurrent"
            >
              <Icon :name="isInCompare(product.id) ? 'check' : 'compare'" :size="15" />
              <span>{{ isInCompare(product.id) ? '已在对比' : '加入对比' }}</span>
            </button>
          </div>

          <div v-if="compareStore.seeds.length >= 2" class="cmp-jump">
            <span>当前对比栏已有 {{ compareStore.seeds.length }} 件商品</span>
            <button type="button" class="cmp-jump-btn" @click="openComparePanel">立即展开参数对比 →</button>
          </div>

          <!-- 站内足迹与隐私入口（无跨站链接） -->
          <div class="pref-box">
            <div class="pref-head">
              <Icon name="shield" :size="14" class="pref-ok" />
              <span>{{ !session.me.id ? '登录后可保存足迹与追踪价格' : session.historyPaused ? '本站浏览足迹记录已暂停' : '商品浏览将记录至个人足迹与价格追踪' }}</span>
            </div>
            <div class="pref-links">
              <router-link to="/history" class="pref-link">我的足迹</router-link>
              <button type="button" class="pref-btn" @click="openPrivacyPanel">隐私与推荐设置</button>
            </div>
          </div>

          <div class="desc-section">
            <h3>产品亮点与参数说明</h3>
            <p>{{ product.description }}</p>
            <div class="tag-list">
              <span v-for="t in product.tagList" :key="t" class="tag-pill"># {{ t }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- Similar Products with Direct Compare Action -->
      <section v-if="product.similarProducts && product.similarProducts.length > 0" ref="similarRef" class="similar-sec">
        <div class="sim-head">
          <div>
            <h2>同类严选推荐</h2>
            <p>可将下方同类现货直接加入对比栏，与当前商品逐项横评</p>
          </div>
        </div>
        <div class="sim-grid">
          <router-link
            v-for="sp in product.similarProducts"
            :key="sp.id"
            :to="`/product/${sp.id}`"
            class="sim-card card"
          >
            <div class="sim-img-wrap">
              <img :src="sp.coverImage" :alt="sp.title" class="sim-img" @error="onImgError" />
              <span v-if="sp.stock <= 50 && sp.stock > 0" class="sim-low">余 {{ sp.stock }} 件</span>
            </div>
            <div class="sim-body">
              <div class="sim-meta num">
                <span><Icon name="star" :size="11" class="star-ico" /> {{ sp.rating.toFixed(1) }}</span>
                <span>已售 {{ sp.salesCount }}</span>
              </div>
              <h4>{{ sp.title }}</h4>
              <div class="sim-foot">
                <strong class="sim-price num">¥{{ sp.price.toLocaleString('zh-CN') }}</strong>
                <button
                  type="button"
                  :class="['compare-add sim-cmp', { active: isInCompare(sp.id) }]"
                  @click="handleCompareSimilar(sp, $event)"
                >
                  <Icon :name="isInCompare(sp.id) ? 'check' : 'compare'" :size="11" />
                  <span>{{ isInCompare(sp.id) ? '已加' : '对比' }}</span>
                </button>
              </div>
            </div>
          </router-link>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.detail-page { padding-top: 18px; }
.breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  font-size: 13px;
  color: var(--ink-3);
  margin-bottom: 12px;
}
.crumb-cur { color: var(--ink); font-weight: 600; }
.return-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #eff6ff;
  color: #1d4ed8;
  border: 1px solid #bfdbfe;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 12px;
}
.off-banner {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  padding: 15px 18px;
  border-radius: 14px;
  margin-bottom: 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.off-banner.warn { background: var(--amber-soft); border-color: #fde68a; color: #92400e; }
.off-left { display: flex; align-items: flex-start; gap: 10px; }
.off-banner p { font-size: 13px; margin-top: 2px; }
.off-ops { display: flex; gap: 8px; flex-wrap: wrap; }

.loading-box {
  padding: 56px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--ink-2);
}

.detail-grid {
  padding: 28px;
  display: grid;
  grid-template-columns: 1fr 1.08fr;
  gap: 38px;
}
.main-img-wrap {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: 16px;
  overflow: hidden;
  background: var(--surface-soft);
}
.main-img { width: 100%; height: 100%; object-fit: cover; }
.img-overlay-tag {
  position: absolute;
  left: 14px;
  top: 14px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(20, 21, 23, 0.85);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}
.img-counter {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(20, 21, 23, 0.72);
  color: #fff;
  font-size: 11.5px;
  font-weight: 700;
}
.thumb-row { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 10px; }
.thumb-btn {
  width: 78px;
  height: 60px;
  border-radius: 10px;
  overflow: hidden;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
  background: var(--surface-soft);
}
.thumb-btn.active { border-color: var(--ink); }
.thumb-btn img { width: 100%; height: 100%; object-fit: cover; }

.promise-strip {
  margin-top: 16px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}
.promise-item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}

.top-badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.rating-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; color: var(--ink-2); font-weight: 600; }
.star-ico { color: #f59e0b; }
.stock-pill-inline {
  margin-left: auto;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
}
.stock-pill-inline.ok { background: var(--emerald-soft); color: var(--emerald); }
.stock-pill-inline.low { background: var(--amber-soft); color: var(--amber); }
.stock-pill-inline.out, .stock-pill-inline.off { background: var(--accent-soft); color: var(--accent); }

.prod-name { font-size: 27px; font-weight: 800; line-height: 1.24; letter-spacing: -0.02em; }
.prod-subtitle { margin-top: 8px; color: var(--ink-2); font-size: 14px; }

.price-panel {
  margin-top: 18px;
  padding: 16px 18px;
  border-radius: 14px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}
.price-main { display: flex; align-items: baseline; flex-wrap: wrap; gap: 5px; }
.yen { color: var(--accent); font-weight: 700; font-size: 18px; }
.amount { color: var(--accent); font-size: 34px; font-weight: 800; letter-spacing: -0.02em; }
.orig { margin-left: 8px; font-size: 14px; color: var(--ink-3); text-decoration: line-through; }
.save-badge {
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 700;
}
.stock-info { margin-top: 6px; font-size: 12.5px; color: var(--ink-2); }

.spec-list { margin-top: 20px; display: flex; flex-direction: column; gap: 15px; }
.spec-title { font-size: 13px; font-weight: 700; margin-bottom: 8px; }
.spec-values { display: flex; flex-wrap: wrap; gap: 8px; }
.spec-chip {
  padding: 7px 14px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.spec-chip:hover { border-color: var(--ink); }
.spec-chip.active { border-color: var(--ink); background: var(--ink); color: #fff; }
.qty-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.qty-control {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  overflow: hidden;
}
.qty-control button {
  width: 34px;
  height: 34px;
  border: none;
  background: var(--surface-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.qty-control button:disabled { opacity: 0.4; cursor: not-allowed; }
.qty-control span { width: 44px; text-align: center; font-weight: 700; }
.qty-hint { font-size: 12px; color: var(--ink-3); }

.action-row { margin-top: 22px; display: flex; gap: 10px; flex-wrap: wrap; }
.buy-btn { flex: 1; min-width: 170px; padding: 12px 22px; font-size: 15px; }
.fav-large, .detail-cmp { padding: 12px 18px; }

.cmp-jump {
  margin-top: 12px;
  padding: 9px 14px;
  border-radius: 10px;
  background: #141517;
  color: #fff;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}
.cmp-jump-btn {
  border: none;
  background: transparent;
  color: #fda4af;
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
}

.pref-box {
  margin-top: 16px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12.5px;
}
.pref-head { display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--ink-2); }
.pref-ok { color: var(--emerald); }
.pref-links { display: flex; gap: 14px; }
.pref-link, .pref-btn {
  font-weight: 600;
  color: var(--ink);
  border: none;
  background: transparent;
  font-size: 12.5px;
  cursor: pointer;
}
.pref-link:hover, .pref-btn:hover { color: var(--accent); }

.desc-section { margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--border); }
.desc-section h3 { font-size: 15px; font-weight: 700; margin-bottom: 8px; }
.desc-section p { font-size: 14px; color: var(--ink-2); line-height: 1.75; }
.tag-list { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
.tag-pill { font-size: 12px; color: var(--ink-2); background: var(--surface-soft); padding: 3px 10px; border-radius: 6px; }

.similar-sec { margin-top: 34px; }
.sim-head { margin-bottom: 14px; }
.sim-head h2 { font-size: 19px; font-weight: 800; }
.sim-head p { font-size: 12.5px; color: var(--ink-3); margin-top: 2px; }
.sim-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.sim-card { overflow: hidden; display: flex; flex-direction: column; transition: transform 0.18s, box-shadow 0.18s; }
.sim-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-md); }
.sim-img-wrap { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: var(--surface-soft); }
.sim-img { width: 100%; height: 100%; object-fit: cover; }
.sim-low {
  position: absolute;
  left: 8px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(255, 251, 235, 0.94);
  color: var(--amber);
  font-size: 10.5px;
  font-weight: 700;
}
.sim-body { padding: 12px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.sim-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--ink-3); }
.sim-body h4 { font-size: 13.5px; font-weight: 700; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sim-foot { margin-top: auto; padding-top: 6px; display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.sim-price { color: var(--accent); font-size: 15.5px; }
.sim-cmp {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.sim-cmp.active { background: var(--ink); border-color: var(--ink); color: #fff; }

@media (max-width: 960px) {
  .detail-grid { grid-template-columns: 1fr; padding: 18px; gap: 22px; }
  .sim-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 520px) {
  .promise-strip{padding:9px 4px;gap:2px}
  .promise-item{font-size:11px;flex-direction:column;gap:3px;text-align:center}
  .prod-name{font-size:clamp(18px,5.2vw,23px);text-wrap:balance}
  .detail-grid{padding:12px;gap:16px}
  .top-badges{gap:6px}
  .stock-pill-inline{font-size:11px;padding:3px 6px}
  .sim-grid { grid-template-columns: 1fr; }
}
</style>
