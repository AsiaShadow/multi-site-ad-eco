<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from '../components/Icon.vue'
import {
  notify,
  refreshCart,
  reportBehaviorIfLinked,
  session,
  startPersonalizationLink
} from '../stores/session'

interface SpecGroup {
  name: string
  values: string[]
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

async function loadDetail(id: number) {
  loading.value = true
  errorMsg.value = ''
  fromAdNotice.value = ''
  try {
    const p = await api.getProduct(id)
    product.value = p
    activeImg.value = p.coverImage
    selectedSpecs.value = {}
    specs.value.forEach((g) => {
      if (g.values.length > 0) selectedSpecs.value[g.name] = g.values[0]
    })
    quantity.value = 1

    const fromSite = String(route.query.from || route.query.utm_source || '')
    const clickRef = String(route.query.ad_click_id || route.query.token || route.query.ref || '')
    if (fromSite || clickRef) {
      fromAdNotice.value = '来自站外精选推荐直达'
      api.recordVisit({ productId: p.id, sourceSite: fromSite || 'media_ad', clickRef }).catch(() => {})
    }

    triggerViewBehavior()
  } catch (e: any) {
    errorMsg.value = e.message || '加载商品详情失败'
  } finally {
    loading.value = false
  }
}

function triggerViewBehavior() {
  if (!product.value || product.value.status !== 'ON_SALE') return
  if (session.me.linked && reportedViewForId.value !== product.value.id) {
    reportedViewForId.value = product.value.id
    reportBehaviorIfLinked(product.value.id, product.value.category, 'VIEW')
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
      reportBehaviorIfLinked(product.value.id, product.value.category, 'FAVORITE')
    } else {
      notify('已取消收藏', 'info')
    }
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleAddCart() {
  if (!product.value) return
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
    reportBehaviorIfLinked(product.value.id, product.value.category, 'ADD_CART')
  } catch (e: any) {
    notify(e.message || '加入购物袋失败', 'error')
  }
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
    if (id > 0) loadDetail(id)
  },
  { immediate: true }
)

watch(
  () => session.me.linked,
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
      <div v-if="product.status === 'OFF_SHELF'" class="off-banner" role="status">
        <div class="off-left">
          <Icon name="alert" :size="18" />
          <div>
            <strong>该商品当前已下架，暂不支持购买</strong>
            <p v-if="product.offShelfReason">原因：{{ product.offShelfReason }}</p>
            <p v-else>您可以直接浏览下方同类现货推荐。</p>
          </div>
        </div>
        <router-link to="/" class="btn btn-outline btn-sm">去逛其他严选</router-link>
      </div>

      <section class="detail-grid card">
        <div class="gallery-col">
          <div class="main-img-wrap">
            <img :src="activeImg || product.coverImage" :alt="product.title" class="main-img" @error="onImgError" />
          </div>
          <div class="thumb-row">
            <button
              v-for="(img, idx) in gallery"
              :key="idx"
              :class="['thumb-btn', { active: activeImg === img }]"
              @click="activeImg = img"
            >
              <img :src="img" :alt="`${product.title} 视图 ${idx + 1}`" @error="onImgError" />
            </button>
          </div>
        </div>

        <div class="info-col">
          <div class="top-badges">
            <span :class="['badge', `badge-${product.category}`]">
              {{ CATEGORY_LABELS[product.category] || product.category }}
            </span>
            <span class="rating-pill">
              <Icon name="star" :size="13" class="star-ico" />
              {{ product.rating.toFixed(1) }} · 已售 {{ product.salesCount }}
            </span>
          </div>

          <h1 class="prod-name">{{ product.title }}</h1>
          <p class="prod-subtitle">{{ product.subtitle }}</p>

          <div class="price-panel">
            <div class="price-main">
              <span class="yen">¥</span>
              <span class="amount">{{ product.price.toLocaleString('zh-CN') }}</span>
              <span v-if="product.originalPrice > product.price" class="orig">
                ¥{{ product.originalPrice.toLocaleString('zh-CN') }}
              </span>
            </div>
            <div class="stock-info">
              <Icon name="shield" :size="13" />
              <span>库存 {{ product.stock }} 件 · 官方旗舰直发 · 7天无理由退换</span>
            </div>
          </div>

          <div class="spec-list">
            <div v-for="group in specs" :key="group.name" class="spec-group">
              <div class="spec-title">{{ group.name }}</div>
              <div class="spec-values">
                <button
                  v-for="v in group.values"
                  :key="v"
                  :class="['spec-chip', { active: selectedSpecs[group.name] === v }]"
                  @click="selectedSpecs[group.name] = v"
                >
                  {{ v }}
                </button>
              </div>
            </div>

            <div class="spec-group">
              <div class="spec-title">数量</div>
              <div class="qty-control">
                <button aria-label="减少数量" @click="quantity = Math.max(1, quantity - 1)">
                  <Icon name="minus" :size="14" />
                </button>
                <span>{{ quantity }}</span>
                <button aria-label="增加数量" @click="quantity = Math.min(product.stock || 99, quantity + 1)">
                  <Icon name="plus" :size="14" />
                </button>
              </div>
            </div>
          </div>

          <div class="action-row">
            <button
              class="btn btn-accent buy-btn"
              :disabled="product.status !== 'ON_SALE'"
              @click="handleAddCart"
            >
              <Icon name="bag" :size="16" />
              <span>{{ product.status === 'ON_SALE' ? '加入购物袋' : '商品已下架' }}</span>
            </button>
            <button
              :class="['btn fav-large', product.favorited ? 'btn-primary' : 'btn-outline']"
              @click="handleToggleFavorite"
            >
              <Icon :name="product.favorited ? 'heart-fill' : 'heart'" :size="16" />
              <span>{{ product.favorited ? '已收藏' : '收藏' }}</span>
            </button>
          </div>

          <!-- 简洁明示的个性化推荐提示 -->
          <div class="pref-box">
            <template v-if="session.me.linked">
              <div class="pref-head">
                <Icon name="check" :size="14" class="pref-ok" />
                <span>已开启个性化推荐 · 关联站点将参考你的偏好</span>
              </div>
              <div class="pref-links">
                <a href="/news/" class="pref-link">潮汐资讯 <Icon name="external" :size="12" /></a>
                <a href="/reels/" class="pref-link">光年视界 <Icon name="external" :size="12" /></a>
              </div>
            </template>
            <template v-else>
              <div class="pref-head">
                <Icon name="sparkles" :size="14" />
                <span>个性化推荐未开启</span>
              </div>
              <button class="btn btn-outline btn-sm" @click="startPersonalizationLink">
                关联个性化推荐
              </button>
            </template>
          </div>

          <div class="desc-section">
            <h3>产品说明</h3>
            <p>{{ product.description }}</p>
            <div class="tag-list">
              <span v-for="t in product.tagList" :key="t" class="tag-pill">{{ t }}</span>
            </div>
          </div>
        </div>
      </section>

      <section v-if="product.similarProducts && product.similarProducts.length > 0" class="similar-sec">
        <h2>同类严选推荐</h2>
        <div class="sim-grid">
          <router-link
            v-for="sp in product.similarProducts"
            :key="sp.id"
            :to="`/product/${sp.id}`"
            class="sim-card card"
          >
            <img :src="sp.coverImage" :alt="sp.title" class="sim-img" @error="onImgError" />
            <div class="sim-body">
              <h4>{{ sp.title }}</h4>
              <strong class="sim-price">¥{{ sp.price.toLocaleString('zh-CN') }}</strong>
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
  padding: 14px 18px;
  border-radius: 14px;
  margin-bottom: 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.off-left { display: flex; align-items: flex-start; gap: 10px; }
.off-banner p { font-size: 13px; margin-top: 2px; }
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
  grid-template-columns: 1fr 1.05fr;
  gap: 36px;
}
.main-img-wrap {
  aspect-ratio: 4 / 3;
  border-radius: 14px;
  overflow: hidden;
  background: var(--surface-soft);
}
.main-img { width: 100%; height: 100%; object-fit: cover; }
.thumb-row {
  margin-top: 12px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.thumb-btn {
  width: 76px;
  height: 58px;
  border-radius: 10px;
  overflow: hidden;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
  background: var(--surface-soft);
}
.thumb-btn.active { border-color: var(--ink); }
.thumb-btn img { width: 100%; height: 100%; object-fit: cover; }
.top-badges { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.rating-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; color: var(--ink-2); font-weight: 600; }
.star-ico { color: #f59e0b; }
.prod-name { font-size: 26px; font-weight: 800; line-height: 1.25; letter-spacing: -0.02em; }
.prod-subtitle { margin-top: 8px; color: var(--ink-2); font-size: 14px; }
.price-panel {
  margin-top: 18px;
  padding: 15px 18px;
  border-radius: 12px;
  background: var(--bg);
  border: 1px solid var(--border);
}
.price-main { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px; }
.yen { color: var(--accent); font-weight: 700; font-size: 18px; }
.amount { color: var(--accent); font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
.orig { margin-left: 10px; font-size: 14px; color: var(--ink-3); text-decoration: line-through; }
.stock-info {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-2);
}
.spec-list { margin-top: 20px; display: flex; flex-direction: column; gap: 14px; }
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
.qty-control span { width: 44px; text-align: center; font-weight: 700; }
.action-row { margin-top: 22px; display: flex; gap: 12px; flex-wrap: wrap; }
.buy-btn { flex: 1; min-width: 180px; padding: 12px 22px; font-size: 15px; }
.fav-large { padding: 12px 22px; }
.pref-box {
  margin-top: 18px;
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
.pref-links { display: flex; gap: 12px; }
.pref-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
  color: var(--ink);
}
.pref-link:hover { color: var(--accent); }
.desc-section { margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--border); }
.desc-section h3 { font-size: 15px; font-weight: 700; margin-bottom: 8px; }
.desc-section p { font-size: 14px; color: var(--ink-2); line-height: 1.75; }
.tag-list { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
.tag-pill { font-size: 12px; color: var(--ink-2); background: var(--surface-soft); padding: 3px 10px; border-radius: 6px; }
.similar-sec { margin-top: 32px; }
.similar-sec h2 { font-size: 19px; font-weight: 800; margin-bottom: 14px; }
.sim-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.sim-card { overflow: hidden; transition: transform 0.18s, box-shadow 0.18s; }
.sim-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-md); }
.sim-img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; }
.sim-body { padding: 12px; }
.sim-body h4 { font-size: 13.5px; font-weight: 700; margin-bottom: 5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sim-price { color: var(--accent); font-size: 15px; }

@media (max-width: 900px) {
  .detail-grid { grid-template-columns: 1fr; padding: 18px; gap: 22px; }
  .sim-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
