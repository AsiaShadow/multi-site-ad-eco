<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  api,
  CATEGORY_LABELS,
  safeUuid,
  type PlatformCampaign,
  type Product
} from '../api/client'
import Icon from '../components/Icon.vue'
import { notify, session } from '../stores/session'

const activeTab = ref<'products' | 'campaigns' | 'visits'>('products')
const products = ref<Product[]>([])
const campaigns = ref<PlatformCampaign[]>([])
const visits = ref<any[]>([])
const loading = ref(false)
const campaignError = ref('')
const failedOfflineIds = ref<number[]>([])

const productModalOpen = ref(false)
const editingProductId = ref<number | null>(null)
const productForm = reactive({
  title: '',
  subtitle: '',
  category: 'sports',
  tags: '',
  price: 999,
  originalPrice: 1299,
  stock: 100,
  coverImage: '/mall/images/prod-1-shoe.jpg',
  description: ''
})

const adModalOpen = ref(false)
const adSubmitting = ref(false)
const adFormError = ref('')
const adForm = reactive({
  reelsImage: '',
  productId: 1,
  title: '',
  image: '/mall/images/prod-1-shoe.jpg',
  category: 'sports',
  mode: 'CPC' as 'CPC' | 'VCPM',
  price: 0.5,
  budget: 100,
  daily: 30,
  requestId: ''
})

const presetImages = [
  { label: '碳板跑鞋', url: '/mall/images/prod-1-shoe.jpg' },
  { label: '降噪头戴耳机', url: '/mall/images/prod-2-headphone.jpg' },
  { label: '全画幅微单', url: '/mall/images/prod-3-camera.jpg' },
  { label: '高山露营帐篷', url: '/mall/images/prod-4-tent.jpg' },
  { label: 'GPS运动腕表', url: '/mall/images/prod-5-watch.jpg' },
  { label: '真无线耳机', url: '/mall/images/prod-6-earbuds.jpg' },
  { label: '35mm定焦镜头', url: '/mall/images/prod-7-lens.jpg' },
  { label: '45L登山背包', url: '/mall/images/prod-8-backpack.jpg' }
]

const isMerchant = computed(() => session.me.role === 'MERCHANT')

const campaignByProduct = computed(() => {
  const map = new Map<number, PlatformCampaign>()
  for (const c of campaigns.value) {
    const existing = map.get(c.productId)
    if (!existing || c.id > existing.id) map.set(c.productId, c)
  }
  return map
})

const stats = computed(() => ({
  totalProducts: products.value.length,
  onSale: products.value.filter((p) => p.status === 'ON_SALE').length,
  approvedAds: campaigns.value.filter((c) => c.status === 'APPROVED').length,
  pendingOrRejected: campaigns.value.filter((c) => c.status === 'PENDING' || c.status === 'REJECTED').length
}))

const statusLabels: Record<string, string> = {
  PENDING: '待审核',
  APPROVED: '已通过',
  REJECTED: '已驳回',
  PAUSED: '已暂停'
}

async function loadAll() {
  if (!isMerchant.value) return
  loading.value = true
  campaignError.value = ''
  try {
    const prodRes = await api.listProducts({ includeOffShelf: true })
    products.value = prodRes.items
  } catch (e: any) {
    notify(e.message || '读取商品失败', 'error')
  }

  try {
    campaigns.value = await api.listCampaigns()
  } catch (e: any) {
    campaignError.value = e.message || '暂未连接到广告平台'
    campaigns.value = []
  }

  try {
    visits.value = await api.listVisits()
  } catch {
    visits.value = []
  }
  loading.value = false
}

function openCreateProduct() {
  editingProductId.value = null
  Object.assign(productForm, {
    title: '',
    subtitle: '',
    category: 'sports',
    tags: '',
    price: 999,
    originalPrice: 1299,
    stock: 100,
    coverImage: '/mall/images/prod-1-shoe.jpg',
    description: ''
  })
  productModalOpen.value = true
}

function openEditProduct(p: Product) {
  editingProductId.value = p.id
  Object.assign(productForm, {
    title: p.title,
    subtitle: p.subtitle,
    category: p.category,
    tags: p.tags,
    price: p.price,
    originalPrice: p.originalPrice,
    stock: p.stock,
    coverImage: p.coverImage,
    description: p.description
  })
  productModalOpen.value = true
}

async function saveProduct() {
  if (!productForm.title.trim()) {
    notify('请填写商品标题', 'error')
    return
  }
  try {
    if (editingProductId.value) {
      await api.updateProduct(editingProductId.value, { ...productForm })
      notify('商品已更新', 'success')
    } else {
      await api.createProduct({ ...productForm })
      notify('新商品已发布上架', 'success')
    }
    productModalOpen.value = false
    await loadAll()
  } catch (e: any) {
    notify(e.message || '保存失败', 'error')
  }
}

async function toggleShelf(p: Product) {
  const nextStatus = p.status === 'ON_SALE' ? 'OFF_SHELF' : 'ON_SALE'
  const reason = nextStatus === 'OFF_SHELF' ? '商家自主下架调整库存' : ''
  try {
    await api.toggleProductStatus(p.id, nextStatus, reason)
    notify(nextStatus === 'OFF_SHELF' ? '商品已下架' : '商品已重新上架', 'success')
    if (nextStatus === 'OFF_SHELF') {
      try {
        await api.notifyOffline(p.id)
        failedOfflineIds.value = failedOfflineIds.value.filter((id) => id !== p.id)
        notify('已通知广告平台同步暂停关联计划', 'success')
      } catch {
        if (!failedOfflineIds.value.includes(p.id)) failedOfflineIds.value.push(p.id)
        notify('商品已下架，通知平台停投失败，可点击重试', 'error')
      }
    }
    await loadAll()
  } catch (e: any) {
    notify(e.message || '切换状态失败', 'error')
  }
}

async function retryOffline(productId: number) {
  try {
    await api.notifyOffline(productId)
    failedOfflineIds.value = failedOfflineIds.value.filter((id) => id !== productId)
    notify('重试通知平台停投成功', 'success')
    await loadAll()
  } catch (e: any) {
    notify(e.message || '重试失败，请稍后再试', 'error')
  }
}

function openAdModalForProduct(p: Product, existing?: PlatformCampaign) {
  adFormError.value = ''
  adForm.productId = p.id
  adForm.title = existing ? existing.title : `${p.title} · 限时直降`
  adForm.reelsImage = existing?.reelsImage || ''
  adForm.image = existing ? existing.image : p.coverImage
  adForm.category = p.category
  adForm.mode = existing ? existing.mode : 'CPC'
  adForm.price = existing ? existing.price : adForm.mode === 'CPC' ? 0.5 : 10
  adForm.budget = existing ? existing.budget : 100
  adForm.daily = existing ? existing.daily : 30
  adForm.requestId = `REQ-${p.id}-${safeUuid().slice(0, 8)}`
  adModalOpen.value = true
}

function openAdModalForCampaign(c: PlatformCampaign) {
  const p = products.value.find((x) => x.id === c.productId)
  if (p) {
    openAdModalForProduct(p, c)
    return
  }
  adFormError.value = ''
  adForm.productId = c.productId
  adForm.title = c.title
  adForm.reelsImage = c.reelsImage || ''
  adForm.image = c.image || '/mall/images/prod-1-shoe.jpg'
  adForm.category = c.category || 'sports'
  adForm.mode = c.mode || 'CPC'
  adForm.price = c.price || 0.5
  adForm.budget = c.budget || 100
  adForm.daily = c.daily || 30
  adForm.requestId = `REQ-${c.productId}-${safeUuid().slice(0, 8)}`
  adModalOpen.value = true
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

function onModeChange() {
  adForm.price = adForm.mode === 'CPC' ? 0.5 : 10
}

function onSelectAdProduct() {
  const p = products.value.find((item) => item.id === adForm.productId)
  if (!p) return
  adForm.title = `${p.title} · 限时专享`
  adForm.reelsImage = ''
  adForm.image = p.coverImage
  adForm.category = p.category
  adForm.requestId = `REQ-${p.id}-${safeUuid().slice(0, 8)}`
}

async function submitCampaign() {
  adFormError.value = ''
  if (!adForm.title.trim()) {
    adFormError.value = '请填写广告推广标题'
    return
  }
  if (Number(adForm.price) <= 0 || Number(adForm.budget) <= 0 || Number(adForm.daily) <= 0) {
    adFormError.value = '出价、日限额与总预算均需大于 0'
    return
  }
  if (Number(adForm.daily) > Number(adForm.budget)) {
    adFormError.value = '日预算上限不能超过计划总预算'
    return
  }
  adSubmitting.value = true
  try {
    await api.createCampaign({
      productId: Number(adForm.productId),
      title: adForm.title.trim(),
      image: adForm.image.trim(),
      reelsImage: adForm.reelsImage.trim(),
      category: adForm.category,
      mode: adForm.mode,
      price: Number(adForm.price),
      budget: Number(adForm.budget),
      daily: Number(adForm.daily),
      requestId: adForm.requestId
    })
    notify('推广计划已提交至聚量智投，等待审核', 'success')
    adModalOpen.value = false
    activeTab.value = 'campaigns'
    await loadAll()
  } catch (e: any) {
    adFormError.value = e.message || '提交失败，可直接重试（沿用原请求号）'
  } finally {
    adSubmitting.value = false
  }
}

onMounted(loadAll)
watch(() => session.me.role, loadAll)
</script>

<template>
  <div class="container merchant-page">
    <div v-if="!isMerchant" class="card guard-box">
      <span class="guard-ico"><Icon name="store" :size="28" /></span>
      <h2>商家商品与推广中心</h2>
      <p>请使用认证商家账号登录以管理商品与推广计划。</p>
      <button class="btn btn-primary" @click="session.authOpen = true">登录商家账号</button>
    </div>

    <template v-else>
      <div class="wb-head">
        <div>
          <span class="badge badge-sports">商家中心</span>
          <h1>商品与推广管理</h1>
          <p>维护在售商品库存、生成双端推广素材送审并追踪审核进度</p>
        </div>
        <div class="wb-actions">
          <button class="btn btn-outline btn-sm" @click="loadAll">
            <Icon name="refresh" :size="14" /> 同步状态
          </button>
          <button class="btn btn-primary btn-sm" @click="openCreateProduct">
            <Icon name="plus" :size="14" /> 发布新商品
          </button>
          <a href="/ads/" class="btn btn-accent btn-sm">
            <span>进入聚量智投</span>
            <Icon name="external" :size="13" />
          </a>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi card">
          <span class="kpi-label">全部商品</span>
          <strong>{{ stats.totalProducts }}</strong>
        </div>
        <div class="kpi card">
          <span class="kpi-label">在售商品</span>
          <strong class="ok">{{ stats.onSale }}</strong>
        </div>
        <div class="kpi card">
          <span class="kpi-label">审核通过计划</span>
          <strong class="indigo">{{ stats.approvedAds }}</strong>
        </div>
        <div class="kpi card">
          <span class="kpi-label">待审 / 待修改</span>
          <strong class="warn">{{ stats.pendingOrRejected }}</strong>
        </div>
      </div>

      <div class="wb-tabs">
        <button :class="['wb-tab', { active: activeTab === 'products' }]" @click="activeTab = 'products'">
          商品管理 ({{ products.length }})
        </button>
        <button :class="['wb-tab', { active: activeTab === 'campaigns' }]" @click="activeTab = 'campaigns'">
          推广送审记录 ({{ campaigns.length }})
        </button>
        <button :class="['wb-tab', { active: activeTab === 'visits' }]" @click="activeTab = 'visits'">
          来源访问记录 ({{ visits.length }})
        </button>
      </div>

      <div v-if="campaignError" class="warn-strip">
        <Icon name="alert" :size="15" />
        <span>{{ campaignError }}（本地商品管理可正常使用）</span>
      </div>

      <!-- Tab 1: Products -->
      <div v-if="activeTab === 'products'" class="card table-wrap">
        <div v-if="loading && products.length === 0" class="empty-inner">正在加载商品数据…</div>
        <div v-else-if="products.length === 0" class="empty-inner">
          <p>暂无商品，点击右上角「发布新商品」开始上架。</p>
        </div>
        <table v-else class="data-table">
          <thead>
            <tr>
              <th>商品</th>
              <th>类目 / 标签</th>
              <th>售价 / 库存</th>
              <th>上架状态</th>
              <th>关联推广状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in products" :key="p.id">
              <td>
                <div class="prod-cell">
                  <img :src="p.coverImage" :alt="p.title" class="tbl-thumb" @error="onImgError" />
                  <div>
                    <router-link :to="`/product/${p.id}`" class="tbl-title">#{{ p.id }} {{ p.title }}</router-link>
                    <div class="tbl-sub">{{ p.subtitle }}</div>
                  </div>
                </div>
              </td>
              <td>
                <span :class="['badge', `badge-${p.category}`]">{{ CATEGORY_LABELS[p.category] }}</span>
                <div class="tbl-sub">{{ p.tags }}</div>
              </td>
              <td>
                <strong>¥{{ p.price.toLocaleString('zh-CN') }}</strong>
                <div class="tbl-sub">库存 {{ p.stock }}</div>
              </td>
              <td>
                <span :class="['badge', p.status === 'ON_SALE' ? 'badge-approved' : 'badge-paused']">
                  {{ p.status === 'ON_SALE' ? '在售' : '已下架' }}
                </span>
                <button
                  v-if="failedOfflineIds.includes(p.id)"
                  class="retry-link"
                  @click="retryOffline(p.id)"
                >
                  重试通知停投
                </button>
              </td>
              <td>
                <template v-if="campaignByProduct.get(p.id)">
                  <span :class="['badge', `badge-${campaignByProduct.get(p.id)!.status.toLowerCase()}`]">
                    {{ statusLabels[campaignByProduct.get(p.id)!.status] || campaignByProduct.get(p.id)!.status }}
                  </span>
                  <div v-if="campaignByProduct.get(p.id)!.reason" class="reject-note">
                    {{ campaignByProduct.get(p.id)!.reason }}
                  </div>
                </template>
                <span v-else class="tbl-sub">未创建</span>
              </td>
              <td>
                <div class="row-ops">
                  <button class="btn btn-accent btn-sm" @click="openAdModalForProduct(p, campaignByProduct.get(p.id))">
                    {{ campaignByProduct.get(p.id) ? '重新送审' : '推广商品' }}
                  </button>
                  <button class="btn btn-outline btn-sm" @click="openEditProduct(p)">编辑</button>
                  <button class="btn btn-ghost btn-sm" @click="toggleShelf(p)">
                    {{ p.status === 'ON_SALE' ? '下架' : '上架' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Tab 2: Campaigns -->
      <div v-else-if="activeTab === 'campaigns'" class="card table-wrap">
        <div v-if="campaigns.length === 0" class="empty-inner">
          <p>暂无已提交的推广计划，请在「商品管理」中选择商品发起推广。</p>
        </div>
        <table v-else class="data-table">
          <thead>
            <tr>
              <th>计划 ID / 标题</th>
              <th>关联商品</th>
              <th>计费与出价</th>
              <th>总预算 / 日限额</th>
              <th>审核状态与说明</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in campaigns" :key="c.id">
              <td>
                <div class="prod-cell">
                  <img :src="c.image" :alt="c.title" class="tbl-thumb" @error="onImgError" />
                  <div>
                    <strong class="tbl-title">#{{ c.id }} {{ c.title }}</strong>
                    <div class="tbl-sub">请求号：{{ c.requestId }}</div>
                  </div>
                </div>
              </td>
              <td>
                <router-link :to="`/product/${c.productId}`" class="link-blue">
                  商品 #{{ c.productId }}
                </router-link>
                <div class="tbl-sub">{{ CATEGORY_LABELS[c.category] || c.category }}</div>
              </td>
              <td>
                <span class="badge badge-audio">{{ c.mode }}</span>
                <div class="tbl-sub">
                  {{ c.mode === 'CPC' ? `¥${c.price}/点击` : `¥${c.price}/千次可见曝光` }}
                </div>
              </td>
              <td>
                <strong>¥{{ c.budget }}</strong>
                <div class="tbl-sub">日限 ¥{{ c.daily }}</div>
              </td>
              <td>
                <span :class="['badge', `badge-${c.status.toLowerCase()}`]">
                  {{ statusLabels[c.status] || c.status }}
                </span>
                <div v-if="c.reason" class="reject-note">原因：{{ c.reason }}</div>
              </td>
              <td>
                <button class="btn btn-outline btn-sm" @click="openAdModalForCampaign(c)">
                  修改重提
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Tab 3: Visits -->
      <div v-else class="card table-wrap">
        <div v-if="visits.length === 0" class="empty-inner">
          <p>暂无站外推广来源访问记录。</p>
        </div>
        <table v-else class="data-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>商品</th>
              <th>来源渠道</th>
              <th>追踪编号</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in visits" :key="v.id">
              <td>{{ v.createdAt }}</td>
              <td>
                <router-link :to="`/product/${v.productId}`" class="link-blue">
                  #{{ v.productId }} {{ v.productTitle }}
                </router-link>
              </td>
              <td><span class="badge badge-camera">{{ v.sourceSite }}</span></td>
              <td class="mono">{{ v.clickRef || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Product Modal -->
      <div v-if="productModalOpen" class="modal-mask" @click.self="productModalOpen = false">
        <div class="modal-lg card" role="dialog" aria-modal="true">
          <div class="m-head">
            <h3>{{ editingProductId ? `编辑商品 #${editingProductId}` : '发布新商品' }}</h3>
            <button class="close-btn" aria-label="关闭" @click="productModalOpen = false">
              <Icon name="close" :size="16" />
            </button>
          </div>
          <div class="form-grid">
            <label class="f-col span-2">
              <span>商品标题 *</span>
              <input v-model="productForm.title" class="input" placeholder="如：疾风 Pro 5 全掌碳板跑鞋" />
            </label>
            <label class="f-col span-2">
              <span>卖点副标题</span>
              <input v-model="productForm.subtitle" class="input" placeholder="提炼核心参数与使用场景" />
            </label>
            <label class="f-col">
              <span>类目 *</span>
              <select v-model="productForm.category" class="select">
                <option value="sports">运动竞速 (sports)</option>
                <option value="audio">声学音频 (audio)</option>
                <option value="camera">影像摄影 (camera)</option>
                <option value="outdoor">山野露营 (outdoor)</option>
              </select>
            </label>
            <label class="f-col">
              <span>标签（逗号分隔）</span>
              <input v-model="productForm.tags" class="input" placeholder="跑鞋,碳板,马拉松" />
            </label>
            <label class="f-col">
              <span>售价（元）</span>
              <input v-model.number="productForm.price" type="number" min="1" class="input" />
            </label>
            <label class="f-col">
              <span>原价（元）</span>
              <input v-model.number="productForm.originalPrice" type="number" min="1" class="input" />
            </label>
            <label class="f-col">
              <span>库存</span>
              <input v-model.number="productForm.stock" type="number" min="0" class="input" />
            </label>
            <label class="f-col">
              <span>商品主图路径</span>
              <input v-model="productForm.coverImage" class="input" placeholder="/mall/images/prod-1-shoe.jpg" />
            </label>
            <div class="f-col span-2">
              <span>快速选用图库</span>
              <div class="preset-row">
                <button
                  v-for="img in presetImages"
                  :key="img.url"
                  type="button"
                  :class="['preset-btn', { active: productForm.coverImage === img.url }]"
                  @click="productForm.coverImage = img.url"
                >
                  {{ img.label }}
                </button>
              </div>
            </div>
            <label class="f-col span-2">
              <span>产品详情</span>
              <textarea v-model="productForm.description" rows="3" class="textarea"></textarea>
            </label>
          </div>
          <div class="m-foot">
            <button class="btn btn-outline" @click="productModalOpen = false">取消</button>
            <button class="btn btn-primary" @click="saveProduct">保存商品</button>
          </div>
        </div>
      </div>

      <!-- Ad Submission Modal -->
      <div v-if="adModalOpen" class="modal-mask" @click.self="adModalOpen = false">
        <div class="modal-xl card" role="dialog" aria-modal="true">
          <div class="m-head">
            <div>
              <h3>提交商品推广计划</h3>
              <p class="m-sub">落地页：<code>/mall/#/product/{{ adForm.productId }}</code> · 请求号：<code>{{ adForm.requestId }}</code></p>
            </div>
            <button class="close-btn" aria-label="关闭" @click="adModalOpen = false">
              <Icon name="close" :size="16" />
            </button>
          </div>

          <div v-if="adFormError" class="err-strip" role="alert">
            <Icon name="alert" :size="15" />
            <span>{{ adFormError }}</span>
          </div>

          <div class="ad-builder">
            <div class="form-grid">
              <label class="f-col span-2">
                <span>1. 选择推广商品</span>
                <select v-model.number="adForm.productId" class="select" @change="onSelectAdProduct">
                  <option v-for="p in products" :key="p.id" :value="p.id">
                    #{{ p.id }} {{ p.title }} ({{ CATEGORY_LABELS[p.category] }} · ¥{{ p.price }})
                  </option>
                </select>
              </label>
              <label class="f-col span-2">
                <span>2. 推广标题 *</span>
                <input v-model="adForm.title" class="input" placeholder="简洁有力的商品推广文案" />
              </label>
              <label class="f-col span-2">
                <span>通用素材图路径</span>
                <input v-model="adForm.image" class="input" />
              </label>
              <label class="f-col span-2">
                <span>视频站专用图（可选）</span>
                <select v-model="adForm.reelsImage" class="input">
                  <option value="">沿用通用素材</option>
                  <option v-if="adForm.reelsImage && !presetImages.some(i=>i.url===adForm.reelsImage)" :value="adForm.reelsImage">已上传的专用图</option>
                  <option v-for="i in presetImages" :key="i.url" :value="i.url">{{i.label}}</option>
                </select>
              </label>
              <div class="f-col span-2">
                <span>快捷切换官方图库</span>
                <div class="preset-row">
                  <button
                    v-for="img in presetImages"
                    :key="img.url"
                    type="button"
                    :class="['preset-btn', { active: adForm.image === img.url }]"
                    @click="adForm.image = img.url"
                  >
                    {{ img.label }}
                  </button>
                </div>
              </div>
              <label class="f-col">
                <span>定向类目</span>
                <select v-model="adForm.category" class="select">
                  <option value="sports">运动竞速 (sports)</option>
                  <option value="audio">声学音频 (audio)</option>
                  <option value="camera">影像摄影 (camera)</option>
                  <option value="outdoor">山野露营 (outdoor)</option>
                </select>
              </label>
              <label class="f-col">
                <span>3. 计费方式</span>
                <select v-model="adForm.mode" class="select" @change="onModeChange">
                  <option value="CPC">CPC（按有效点击）</option>
                  <option value="VCPM">VCPM（按千次可见曝光）</option>
                </select>
              </label>
              <label class="f-col">
                <span>{{ adForm.mode === 'CPC' ? '单次点击出价（元）' : '千次曝光出价（元）' }}</span>
                <input v-model.number="adForm.price" type="number" step="0.1" min="0.1" class="input" />
              </label>
              <label class="f-col">
                <span>日预算上限（元）</span>
                <input v-model.number="adForm.daily" type="number" min="1" class="input" />
              </label>
              <label class="f-col span-2">
                <span>计划总预算（元）</span>
                <input v-model.number="adForm.budget" type="number" min="1" class="input" />
              </label>
            </div>

            <div class="preview-pane">
              <h4>双媒体投放预览</h4>
              <div class="pv-label">潮汐资讯 · 原生信息流卡片</div>
              <div class="pv-news">
                <img :src="adForm.image" :alt="adForm.title" @error="onImgError" />
                <div>
                  <span class="pv-ad-badge">广告 · 星选商城</span>
                  <div class="pv-title">{{ adForm.title || '推广标题预览' }}</div>
                  <div class="pv-cta">查看商品详情</div>
                </div>
              </div>

              <div class="pv-label">光年视界 · 竖版沉浸商品卡</div>
              <div class="pv-reel">
                <img :src="adForm.reelsImage || adForm.image" :alt="adForm.title" @error="onImgError" />
                <div class="pv-reel-overlay">
                  <span class="pv-ad-badge">广告</span>
                  <div class="pv-reel-title">{{ adForm.title || '竖版商品卡预览' }}</div>
                  <div class="pv-reel-btn">立即查看商品详情</div>
                </div>
              </div>
            </div>
          </div>

          <div class="m-foot">
            <button class="btn btn-outline" @click="adModalOpen = false">取消</button>
            <button class="btn btn-accent" :disabled="adSubmitting" @click="submitCampaign">
              {{ adSubmitting ? '提交中…' : '提交平台审核' }}
            </button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.merchant-page { padding-top: 24px; }
.guard-box {
  padding: 56px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.guard-ico {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-2);
  display: grid;
  place-items: center;
}
.guard-box p { font-size: 13.5px; color: var(--ink-2); }
.wb-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.wb-head h1 { font-size: 26px; font-weight: 800; margin-top: 6px; }
.wb-head p { font-size: 13px; color: var(--ink-2); }
.wb-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.kpi { padding: 16px 18px; display: flex; flex-direction: column; gap: 6px; }
.kpi-label { font-size: 12px; color: var(--ink-2); font-weight: 600; }
.kpi strong { font-size: 28px; font-weight: 800; }
.kpi strong.ok { color: var(--emerald); }
.kpi strong.indigo { color: var(--indigo); }
.kpi strong.warn { color: var(--amber); }

.wb-tabs { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.wb-tab {
  padding: 9px 18px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #fff;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
}
.wb-tab.active { background: var(--ink); color: #fff; border-color: var(--ink); }
.warn-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  margin-bottom: 12px;
}
.err-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  margin-bottom: 14px;
}
.table-wrap { overflow-x: auto; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.data-table th {
  text-align: left;
  padding: 12px 16px;
  background: var(--surface-soft);
  color: var(--ink-2);
  font-weight: 700;
  border-bottom: 1px solid var(--border);
}
.data-table td { padding: 13px 16px; border-bottom: 1px solid var(--border); vertical-align: middle; }
.prod-cell { display: flex; align-items: center; gap: 12px; min-width: 220px; }
.tbl-thumb { width: 56px; height: 44px; border-radius: 8px; object-fit: cover; background: var(--surface-soft); flex-shrink: 0; }
.tbl-title { font-weight: 700; color: var(--ink); }
.tbl-sub { font-size: 12px; color: var(--ink-3); margin-top: 2px; }
.reject-note { margin-top: 4px; font-size: 11.5px; color: #b91c1c; max-width: 200px; }
.retry-link {
  display: block;
  margin-top: 4px;
  border: none;
  background: transparent;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  text-decoration: underline;
}
.row-ops { display: flex; gap: 6px; flex-wrap: wrap; }
.link-blue { color: var(--indigo); font-weight: 600; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.empty-inner { padding: 44px 20px; text-align: center; color: var(--ink-2); }

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(17, 19, 21, 0.56);
  backdrop-filter: blur(5px);
  display: grid;
  place-items: center;
  z-index: 100;
  padding: 16px;
  overflow-y: auto;
}
.modal-lg, .modal-xl { width: 100%; padding: 24px; max-height: 92vh; overflow-y: auto; }
.modal-lg { max-width: 680px; }
.modal-xl { max-width: 960px; }
.m-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; }
.m-sub { font-size: 12px; color: var(--ink-3); margin-top: 3px; }
.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--surface-soft);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.f-col { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 600; }
.span-2 { grid-column: span 2; }
.preset-row { display: flex; flex-wrap: wrap; gap: 6px; }
.preset-btn {
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 12px;
  cursor: pointer;
}
.preset-btn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
.ad-builder { display: grid; grid-template-columns: 1.2fr 0.85fr; gap: 24px; }
.preview-pane {
  background: var(--surface-soft);
  padding: 16px;
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.preview-pane h4 { font-size: 14px; font-weight: 800; }
.pv-label { font-size: 11.5px; color: var(--ink-2); font-weight: 600; margin-top: 4px; }
.pv-news {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px;
  display: grid;
  grid-template-columns: 104px 1fr;
  gap: 10px;
  align-items: center;
}
.pv-news img { width: 104px; height: 76px; border-radius: 8px; object-fit: cover; }
.pv-ad-badge {
  display: inline-block;
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  background: #fef3c7;
  color: #92400e;
}
.pv-title { font-size: 13px; font-weight: 700; margin-top: 4px; }
.pv-cta { font-size: 11px; color: var(--accent); font-weight: 700; margin-top: 4px; }
.pv-reel { position: relative; height: 220px; border-radius: 14px; overflow: hidden; background: #111315; }
.pv-reel img { width: 100%; height: 100%; object-fit: cover; opacity: 0.86; }
.pv-reel-overlay {
  position: absolute;
  inset: auto 0 0 0;
  padding: 14px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.86));
  color: #fff;
}
.pv-reel-title { font-size: 14px; font-weight: 700; margin: 6px 0 8px; }
.pv-reel-btn { background: var(--accent); text-align: center; padding: 7px; border-radius: 999px; font-size: 12px; font-weight: 700; }
.m-foot { margin-top: 20px; display: flex; justify-content: flex-end; gap: 10px; }

@media (max-width: 860px) {
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ad-builder { grid-template-columns: 1fr; }
  .form-grid { grid-template-columns: 1fr; }
  .span-2 { grid-column: auto; }
}
</style>
