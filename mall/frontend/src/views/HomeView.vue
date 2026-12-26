<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from '../components/Icon.vue'
import {
  notify,
  refreshCart,
  reportBehaviorIfLinked,
  session,
  startPersonalizationLink
} from '../stores/session'

const route = useRoute()
const router = useRouter()

const products = ref<Product[]>([])
const loading = ref(true)
const errorMsg = ref('')

const category = ref<string>('all')
const keyword = ref<string>('')
const sort = ref<string>('default')
const minPrice = ref<string>('')
const maxPrice = ref<string>('')

const categories = [
  { key: 'all', label: '全部严选' },
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学音频' },
  { key: 'camera', label: '影像摄影' },
  { key: 'outdoor', label: '山野露营' }
]

const pricePresets = [
  { label: '不限价格', min: '', max: '' },
  { label: '¥1000内', min: '', max: '1000' },
  { label: '¥1000-3000', min: '1000', max: '3000' },
  { label: '¥3000+', min: '3000', max: '' }
]

const heroSpotlights = [
  {
    id: 1,
    shortLabel: '疾风跑鞋',
    tag: '运动竞速 · 旗舰新品',
    title: '疾风 Pro 4 全掌碳板跑鞋',
    sub: '198g 轻量结构 · 超临界回弹中底',
    price: '¥1,299',
    img: '/mall/images/prod-1-shoe.jpg'
  },
  {
    id: 2,
    shortLabel: '声域耳机',
    tag: '旗舰声学 · 深度降噪',
    title: '声域 QuietMax 降噪头戴耳机',
    sub: '48dB 宽频自适应降噪 · 60小时续航',
    price: '¥2,199',
    img: '/mall/images/prod-2-headphone.jpg'
  },
  {
    id: 3,
    shortLabel: '光影微单',
    tag: '专业影像 · 全画幅',
    title: '光影 Alpha-7R 微单套机',
    sub: '6100万像素 · AI 实时眼控对焦',
    price: '¥14,999',
    img: '/mall/images/prod-3-camera.jpg'
  },
  {
    id: 4,
    shortLabel: '山脊帐篷',
    tag: '轻量山野 · 高山营地',
    title: '山脊 AirDome 2 双人露营帐篷',
    sub: '整重仅 1.38kg · 抗 8 级山风',
    price: '¥1,899',
    img: '/mall/images/prod-4-tent.jpg'
  }
]

const activeIndex = ref(0)
const activeHero = computed(() => heroSpotlights[activeIndex.value])
const hasActiveFilters = computed(
  () => category.value !== 'all' || !!keyword.value || !!minPrice.value || !!maxPrice.value || sort.value !== 'default'
)

async function loadProducts() {
  loading.value = true
  errorMsg.value = ''
  try {
    const res = await api.listProducts({
      category: category.value,
      q: keyword.value,
      sort: sort.value,
      minPrice: minPrice.value,
      maxPrice: maxPrice.value
    })
    products.value = res.items
  } catch (e: any) {
    errorMsg.value = e.message || '加载商品列表失败'
  } finally {
    loading.value = false
  }
}

function selectCategory(key: string) {
  category.value = key
  loadProducts()
}

function applyPricePreset(min: string, max: string) {
  minPrice.value = min
  maxPrice.value = max
  loadProducts()
}

function resetFilters() {
  category.value = 'all'
  keyword.value = ''
  sort.value = 'default'
  minPrice.value = ''
  maxPrice.value = ''
  router.replace({ path: '/' })
  loadProducts()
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
      reportBehaviorIfLinked(p.id, p.category, 'FAVORITE')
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
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录后加入购物袋', 'info')
    return
  }
  try {
    await api.addToCart(p.id, '标准款', 1)
    await refreshCart()
    notify(`已加入购物袋：${p.title}`, 'success')
    reportBehaviorIfLinked(p.id, p.category, 'ADD_CART')
  } catch (err: any) {
    notify(err.message || '加入失败', 'error')
  }
}

function discountLabel(p: Product): string {
  if (!p.originalPriceCents || p.originalPriceCents <= p.priceCents) return ''
  const off = Math.round(((p.originalPriceCents - p.priceCents) / p.originalPriceCents) * 100)
  return off >= 5 ? `立省 ${off}%` : ''
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

watch(
  () => route.query.q,
  (q) => {
    keyword.value = typeof q === 'string' ? q : ''
    loadProducts()
  },
  { immediate: true }
)

watch(
  () => session.me.id,
  () => {
    if (session.loaded) loadProducts()
  }
)

let heroTimer: number | null = null
onMounted(() => {
  heroTimer = window.setInterval(() => {
    activeIndex.value = (activeIndex.value + 1) % heroSpotlights.length
  }, 5500)
})
onBeforeUnmount(() => {
  if (heroTimer !== null) clearInterval(heroTimer)
})
</script>

<template>
  <div class="home-page">
    <!-- Compact Editorial Flagship Hero (keeps product grid visible on mobile first screen) -->
    <section v-if="!keyword" class="hero-wrap">
      <div class="container">
        <div class="hero-banner">
          <div class="hero-copy">
            <span class="hero-kicker">{{ activeHero.tag }}</span>
            <h1>{{ activeHero.title }}</h1>
            <p class="hero-sub">{{ activeHero.sub }}</p>

            <div class="hero-bottom">
              <div class="hero-price">{{ activeHero.price }}</div>
              <div class="hero-cta">
                <router-link :to="`/product/${activeHero.id}`" class="btn btn-primary btn-sm">
                  <span>立即选购</span>
                  <Icon name="arrow-right" :size="14" />
                </router-link>
                <button
                  v-if="session.me.id > 0 && !session.me.linked"
                  class="btn btn-outline btn-sm"
                  @click="startPersonalizationLink"
                >
                  <Icon name="sparkles" :size="14" />
                  <span>关联个性化推荐</span>
                </button>
              </div>
            </div>

            <div class="hero-switcher" role="tablist" aria-label="精选轮播切换">
              <button
                v-for="(item, idx) in heroSpotlights"
                :key="item.id"
                :class="['sw-item', { active: idx === activeIndex }]"
                :aria-selected="idx === activeIndex"
                @click="activeIndex = idx"
              >
                <span class="sw-idx">0{{ idx + 1 }}</span>
                <span class="sw-label">{{ item.shortLabel }}</span>
              </button>
            </div>
          </div>

          <router-link :to="`/product/${activeHero.id}`" class="hero-visual">
            <img :src="activeHero.img" :alt="activeHero.title" class="hero-img" @error="onImgError" />
          </router-link>
        </div>
      </div>
    </section>

    <!-- Category + Filter Bar -->
    <section class="container filter-section">
      <div class="filter-bar card">
        <div class="cat-pills" role="tablist" aria-label="商品分类">
          <button
            v-for="c in categories"
            :key="c.key"
            :class="['cat-pill', { active: category === c.key }]"
            :aria-selected="category === c.key"
            @click="selectCategory(c.key)"
          >
            {{ c.label }}
          </button>
        </div>

        <div class="filter-controls">
          <div class="preset-chips">
            <button
              v-for="pr in pricePresets"
              :key="pr.label"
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
              class="mini-input"
              placeholder="最低价"
              aria-label="最低价"
              @change="loadProducts"
            />
            <span class="dash">-</span>
            <input
              v-model="maxPrice"
              type="number"
              min="0"
              class="mini-input"
              placeholder="最高价"
              aria-label="最高价"
              @change="loadProducts"
            />
          </div>

          <select v-model="sort" class="sort-select" @change="loadProducts" aria-label="排序方式">
            <option value="default">综合推荐</option>
            <option value="popular">销量优先</option>
            <option value="price_asc">价格从低到高</option>
            <option value="price_desc">价格从高到低</option>
            <option value="newest">最新上架</option>
          </select>

          <button v-if="hasActiveFilters" class="btn btn-ghost btn-sm" @click="resetFilters">
            重置
          </button>
        </div>
      </div>

      <div class="result-bar">
        <span v-if="keyword">
          关键词 “<strong>{{ keyword }}</strong>” 共找到 <strong>{{ products.length }}</strong> 件商品
        </span>
        <span v-else>
          {{ CATEGORY_LABELS[category] || '全部严选' }} · 共 <strong>{{ products.length }}</strong> 件现货
        </span>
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
        <button class="btn btn-primary btn-sm" @click="loadProducts">
          <Icon name="refresh" :size="14" /> 重新加载
        </button>
      </div>

      <div v-else-if="products.length === 0" class="empty-card card">
        <span class="empty-ico"><Icon name="search" :size="26" /></span>
        <h3>未找到符合条件的商品</h3>
        <p>试试放宽价格区间或切换其他品类浏览</p>
        <button class="btn btn-outline btn-sm" @click="resetFilters">查看全部商品</button>
      </div>

      <div v-else class="prod-grid">
        <router-link
          v-for="p in products"
          :key="p.id"
          :to="`/product/${p.id}`"
          class="prod-card card"
        >
          <div class="img-box">
            <img :src="p.coverImage" :alt="p.title" loading="lazy" class="prod-img" @error="onImgError" />
            <span :class="['badge cat-badge', `badge-${p.category}`]">
              {{ CATEGORY_LABELS[p.category] || p.category }}
            </span>
            <span v-if="discountLabel(p)" class="sale-tag">{{ discountLabel(p) }}</span>
            <button
              :class="['fav-btn', { active: p.favorited }]"
              :aria-label="p.favorited ? '取消收藏' : '收藏商品'"
              :title="p.favorited ? '取消收藏' : '收藏商品'"
              @click="handleToggleFav(p, $event)"
            >
              <Icon :name="p.favorited ? 'heart-fill' : 'heart'" :size="16" />
            </button>
          </div>

          <div class="prod-body">
            <h3 class="prod-title">{{ p.title }}</h3>
            <p class="prod-sub">{{ p.subtitle }}</p>
            <div class="prod-tags">
              <span v-for="t in p.tagList.slice(0, 3)" :key="t" class="tag-chip">{{ t }}</span>
            </div>
            <div class="prod-foot">
              <div class="price-col">
                <span class="price-now">¥{{ p.price.toLocaleString('zh-CN') }}</span>
                <span v-if="p.originalPrice > p.price" class="price-orig">
                  ¥{{ p.originalPrice.toLocaleString('zh-CN') }}
                </span>
              </div>
              <div class="meta-right">
                <span class="sales">已售 {{ p.salesCount }}</span>
                <button class="bag-mini" title="加入购物袋" @click="handleQuickCart(p, $event)">
                  <Icon name="plus" :size="12" />
                  <span>加购</span>
                </button>
              </div>
            </div>
          </div>
        </router-link>
      </div>
    </section>
  </div>
</template>

<style scoped>
.hero-wrap {
  padding: 18px 0 6px;
}
.hero-banner {
  display: grid;
  grid-template-columns: 1.05fr 1fr;
  background: #ffffff;
  border: 1px solid var(--border);
  border-radius: 20px;
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  min-height: 278px;
}
.hero-copy {
  padding: 28px 32px 22px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: linear-gradient(135deg, #ffffff 0%, #f8f8f6 100%);
}
.hero-kicker {
  display: inline-block;
  align-self: flex-start;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--accent);
  background: var(--accent-soft);
  padding: 3px 10px;
  border-radius: 999px;
  margin-bottom: 10px;
}
.hero-copy h1 {
  font-size: clamp(22px, 2.5vw, 31px);
  line-height: 1.2;
  letter-spacing: -0.02em;
  font-weight: 800;
  color: var(--ink);
}
.hero-sub {
  margin-top: 8px;
  font-size: 14px;
  color: var(--ink-2);
}
.hero-bottom {
  margin-top: 18px;
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.hero-price {
  font-size: 24px;
  font-weight: 800;
  color: var(--accent);
  letter-spacing: -0.02em;
}
.hero-cta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.hero-switcher {
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.sw-item {
  border: 1px solid transparent;
  background: transparent;
  padding: 7px 8px;
  border-radius: 10px;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-2);
  transition: all 0.16s;
}
.sw-item:hover {
  background: var(--surface-soft);
  color: var(--ink);
}
.sw-item.active {
  background: var(--ink);
  color: #fff;
}
.sw-idx {
  font-size: 10.5px;
  font-weight: 700;
  opacity: 0.65;
}
.sw-label {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hero-visual {
  position: relative;
  overflow: hidden;
  background: var(--surface-soft);
  min-height: 278px;
}
.hero-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s ease;
}
.hero-visual:hover .hero-img {
  transform: scale(1.03);
}

.filter-section {
  margin-top: 16px;
}
.filter-bar {
  padding: 12px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.cat-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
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
.cat-pill:hover {
  border-color: var(--ink);
  color: var(--ink);
}
.cat-pill.active {
  background: var(--ink);
  color: #fff;
  border-color: var(--ink);
}
.filter-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.preset-chips {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.pr-chip {
  border: 1px solid transparent;
  background: var(--surface-soft);
  color: var(--ink-2);
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.pr-chip:hover {
  color: var(--ink);
}
.pr-chip.active {
  background: #fff;
  color: var(--ink);
  border-color: var(--ink);
}
.price-group {
  display: flex;
  align-items: center;
  gap: 5px;
}
.mini-input {
  width: 78px;
  padding: 6px 9px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  font-size: 12.5px;
  outline: none;
}
.mini-input:focus {
  border-color: var(--ink);
}
.dash {
  color: var(--ink-3);
}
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
  font-size: 12.5px;
  color: var(--ink-3);
}
.result-bar strong {
  color: var(--ink);
}

.grid-section {
  margin-top: 12px;
}
.prod-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
}
.skeleton-card {
  height: 340px;
  background: linear-gradient(90deg, #f3f4f6 25%, #e5e7eb 50%, #f3f4f6 75%);
  background-size: 200% 100%;
  animation: shimmer 1.2s infinite;
}
@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.empty-card {
  padding: 52px 20px;
  text-align: center;
  color: var(--ink-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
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
.empty-card h3 { font-size: 16px; color: var(--ink); }
.empty-card p { font-size: 13px; color: var(--ink-3); }

.prod-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}
.prod-card:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-md);
  border-color: var(--border-strong);
}
.img-box {
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--surface-soft);
  overflow: hidden;
}
.prod-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.35s ease;
}
.prod-card:hover .prod-img {
  transform: scale(1.04);
}
.cat-badge {
  position: absolute;
  left: 10px;
  top: 10px;
}
.sale-tag {
  position: absolute;
  left: 10px;
  bottom: 10px;
  background: rgba(17, 19, 21, 0.84);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 6px;
}
.fav-btn {
  position: absolute;
  right: 10px;
  top: 10px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(17, 19, 21, 0.06);
  background: rgba(255, 255, 255, 0.92);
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
  padding: 13px 14px 15px;
  flex: 1;
  display: flex;
  flex-direction: column;
}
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
.prod-tags {
  margin-top: 9px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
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
  justify-content: space-between;
  align-items: flex-end;
  gap: 8px;
}
.price-col {
  display: flex;
  flex-direction: column;
}
.price-now {
  font-size: 18px;
  font-weight: 800;
  color: var(--accent);
  line-height: 1.1;
}
.price-orig {
  font-size: 11.5px;
  color: var(--ink-3);
  text-decoration: line-through;
}
.meta-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.sales {
  font-size: 11px;
  color: var(--ink-3);
}
.bag-mini {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink);
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s;
}
.bag-mini:hover {
  background: var(--ink);
  color: #fff;
  border-color: var(--ink);
}

@media (max-width: 1100px) {
  .prod-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 860px) {
  .hero-banner { grid-template-columns: 1fr 0.85fr; min-height: 220px; }
  .hero-copy { padding: 20px; }
  .hero-switcher { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .prod-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
@media (max-width: 600px) {
  /* 手机端首屏紧凑横版主视觉，确保第一屏直接看到商品网格 */
  .hero-wrap { padding: 10px 0 2px; }
  .hero-banner {
    grid-template-columns: 128px 1fr;
    min-height: 132px;
    border-radius: 14px;
  }
  .hero-visual {
    order: -1;
    min-height: 132px;
  }
  .hero-copy {
    padding: 12px 13px;
  }
  .hero-kicker {
    font-size: 10px;
    padding: 2px 7px;
    margin-bottom: 5px;
  }
  .hero-copy h1 {
    font-size: 15px;
    line-height: 1.25;
  }
  .hero-sub, .hero-switcher {
    display: none;
  }
  .hero-bottom {
    margin-top: 8px;
    gap: 8px;
  }
  .hero-price {
    font-size: 17px;
  }
  .hero-cta .btn {
    padding: 5px 10px;
    font-size: 11.5px;
  }
  .filter-section { margin-top: 10px; }
  .filter-bar { padding: 10px 12px; gap: 8px; }
  .cat-pills {
    flex-wrap: nowrap;
    overflow-x: auto;
    width: 100%;
    scrollbar-width: none;
  }
  .cat-pills::-webkit-scrollbar { display: none; }
  .cat-pill { flex-shrink: 0; padding: 5px 12px; font-size: 12px; }
  .preset-chips, .price-group { display: none; }
  .filter-controls { width: 100%; justify-content: space-between; }
  .sort-select { flex: 1; }
  .prod-grid { gap: 10px; }
  .prod-body { padding: 10px 10px 12px; }
  .prod-title { font-size: 13px; }
  .prod-tags { display: none; }
  .price-now { font-size: 15.5px; }
  .sales { display: none; }
}
</style>
