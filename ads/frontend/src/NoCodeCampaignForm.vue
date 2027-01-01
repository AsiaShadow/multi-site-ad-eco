<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  Link2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Upload,
  Save,
  RotateCcw,
  Sparkles,
  Store,
  ShieldAlert,
  ArrowUpRight,
  Info,
  Trash2,
  Check
} from 'lucide-vue-next'

type Row = Record<string, any>

const MARKETPLACE_LABELS: Record<string, string> = {
  TAOBAO: '淘宝',
  TMALL: '天猫',
  JD: '京东',
  AMAZON: 'Amazon'
}

const props = defineProps<{
  api: (path: string, body?: Row) => Promise<Row>
  categories: Row
  availableMedia: Row[]
  merchant: Row | null
  owner: Row | null
  username: string
  initialPlan: Row | null
}>()

const emit = defineEmits<{
  (e: 'submitted', message: string): void
  (e: 'notify', message: string, bad?: boolean): void
}>()

// 按账号与站点隔离草稿键，切换账号互不串扰
const draftKey = computed(() => {
  const scope = [props.owner?.site || 'nosite', props.username || 'guest'].join('::')
  return `adpulse_v3_draft_${scope}`
})

const form = ref<Row>({
  title: '',
  category: 'audio',
  landing: '',
  store: '',
  image: '',
  reelsImage: '',
  mode: 'CPC',
  price: 0.5,
  daily: 50,
  budget: 200,
  startDate: '',
  endDate: '',
  media: 'all',
  declaration: false,
  productId: 1
})

const imageMeta = ref<{ w: number; h: number; kb: number } | null>(null)
const reelsMeta = ref<{ w: number; h: number; kb: number } | null>(null)

import PortraitTool from './PortraitTool.vue'
function setPortrait(data:string){
 form.value.reelsImage=data
 reelsMeta.value={w:720,h:1280,kb:Math.round(data.length*0.75/1024)}
 previewFormat.value='reels'
 saveDraftSilently()
}
const areaNames:Row={landing:'推广链接',store:'店铺信息',title:'推广标题',image:'广告素材',budget:'投放预算',declaration:'推广授权'}
function correctField(key:string){
 const el=document.getElementById(key==='image'?'nc-step-2':'nc-fix-'+key)
 if(!el)return
 el.focus({preventScroll:true})
 el.scrollIntoView({block:'center',behavior:'smooth'})
}
const previewFormat = ref<'news' | 'reels' | 'banner'>('news')
const parsed = ref<{ landing: string; marketplace: string; externalId: string } | null>(null)
const parsing = ref(false)
const parseError = ref('')
const processing = ref(false)
const submitting = ref(false)
const formError = ref('')

// 草稿多次恢复支持：恢复后不立即删除草稿，仅在用户主动丢弃或送审成功后清理
const savedDraftAvailable = ref(false)
const savedDraftTime = ref('')
const lastAutoSavedAt = ref('')
const draftImageOmitted = ref(false)
const restoredDraft = ref(false)
const draftWarning = ref('')
const manualSave = ref(false)
const draftLoadedOnce = ref(false)

// 并发预览竞态保护
let previewSeq = 0
let lastPreviewInput = ''

// requestId 幂等指纹：相同未改动内容重试复用同一 requestId，任何编辑立即生成新 requestId
const activeRequestId = ref(crypto.randomUUID())
let lastPayloadFingerprint = ''

function computeFingerprint(): string {
  const f = form.value
  return JSON.stringify([
    String(f.title || '').trim(),
    String(f.category || ''),
    String(parsed.value?.landing || f.landing || '').trim(),
    String(f.store || '').trim(),
    String(f.image || ''),
    String(f.reelsImage || ''),
    String(f.mode || ''),
    Number(f.price || 0).toFixed(2),
    Number(f.daily || 0).toFixed(2),
    Number(f.budget || 0).toFixed(2),
    String(f.startDate || ''),
    String(f.endDate || ''),
    String(f.media || 'all'),
    f.declaration ? '1' : '0'
  ])
}

function ensureFreshRequestId(): string {
  const fp = computeFingerprint()
  if (fp !== lastPayloadFingerprint) {
    lastPayloadFingerprint = fp
    activeRequestId.value = crypto.randomUUID()
  }
  return activeRequestId.value
}

const isResubmit = computed(() => Boolean(props.initialPlan?.id))
const walletYuan = computed(() => Number(props.owner?.balance || 0) / 1e6)

const marketplaceName = computed(() => {
  const code = (parsed.value?.marketplace || '').toUpperCase()
  return MARKETPLACE_LABELS[code] || parsed.value?.marketplace || ''
})

const previewImage = computed(() => {
  if (previewFormat.value === 'reels' && form.value.reelsImage) return form.value.reelsImage
  return form.value.image || ''
})

// 实时校验项（不阻塞表单展开，提前暴露问题防误投）
const budgetMismatch = computed(
  () => Number(form.value.daily || 0) > Number(form.value.budget || 0) && Number(form.value.budget || 0) > 0
)

const priceExceedsDaily = computed(() => {
  const price = Number(form.value.price || 0)
  const daily = Number(form.value.daily || 0)
  if (price <= 0 || daily <= 0) return false
  return form.value.mode === 'CPC' && price > daily
})

const dateInvalid = computed(() => {
  const s = String(form.value.startDate || '')
  const e = String(form.value.endDate || '')
  return Boolean(s && e && e < s)
})

const walletWarning = computed(() => {
  const daily = Number(form.value.daily || 0)
  const price = Number(form.value.price || 0)
  if (walletYuan.value <= 0) return '当前模拟余额为 ¥0.00，审核通过后需先模拟充值方可实际扣费展示'
  if (form.value.mode === 'CPC' && walletYuan.value < price) {
    return `当前余额（¥${walletYuan.value.toFixed(2)}）低于单次点击出价，建议先充值或调低出价`
  }
  if (daily > 0 && walletYuan.value < daily) {
    return `当前余额（¥${walletYuan.value.toFixed(2)}）低于每日预算上限，余额耗尽时将自动停投`
  }
  return ''
})

const step1Done = computed(() => Boolean(parsed.value && String(form.value.store || '').trim()))
const step2Done = computed(() => Boolean(String(form.value.title || '').trim() && form.value.image))
const step3Done = computed(
  () =>
    !budgetMismatch.value &&
    !priceExceedsDaily.value &&
    !dateInvalid.value &&
    Number(form.value.price || 0) > 0 &&
    Number(form.value.daily || 0) > 0 &&
    Number(form.value.budget || 0) > 0 &&
    Boolean(form.value.declaration)
)

// 驳回重提变更追踪：提醒商家哪些字段已按驳回意见修正
const resubmitChanges = computed<string[]>(() => {
  const p = props.initialPlan
  if (!p?.id) return []
  const changed: string[] = []
  if (String(form.value.landing || '').trim() !== String(p.landing || '').trim()) changed.push('商品链接')
  if (String(form.value.store || '').trim() !== String(p.store || '').trim()) changed.push('店铺名')
  if (String(form.value.title || '').trim() !== String(p.title || '').trim()) changed.push('推广文案')
  if (form.value.image !== p.image) changed.push('主素材')
  if ((form.value.reelsImage || '') !== (p.reelsImage || '')) changed.push('竖版素材')
  if (form.value.category !== p.category) changed.push('类目')
  if (
    form.value.mode !== p.mode ||
    Number(form.value.price) !== Number(p.price) ||
    Number(form.value.daily) !== Number(p.daily) ||
    Number(form.value.budget) !== Number(p.budget)
  ) {
    changed.push('出价与预算')
  }
  return changed
})

const estimate = computed(() => {
  const price = Math.max(0.01, Number(form.value.price || 0))
  const daily = Math.max(0, Number(form.value.daily || 0))
  const budget = Math.max(0, Number(form.value.budget || 0))
  if (form.value.mode === 'VCPM') {
    const dailyViews = Math.floor((daily / price) * 1000)
    const totalViews = Math.floor((budget / price) * 1000)
    return {
      unitLabel: '次有效可见曝光',
      dailyCap: dailyViews.toLocaleString('zh-CN'),
      totalCap: totalViews.toLocaleString('zh-CN')
    }
  }
  const dailyClicks = Math.floor(daily / price)
  const totalClicks = Math.floor(budget / price)
  return {
    unitLabel: '次有效点击',
    dailyCap: dailyClicks.toLocaleString('zh-CN'),
    totalCap: totalClicks.toLocaleString('zh-CN')
  }
})

const selectedMediaLabel = computed(() => {
  if (!form.value.media || form.value.media === 'all') return '全部已启用发布商'
  const m = props.availableMedia.find((x) => x.site === form.value.media)
  return m ? m.name : String(form.value.media)
})

function detectLocalPlatformHint(url: string): { text: string; bad?: boolean } {
  const raw = url.trim()
  if (!raw) return { text: '' }
  if (!raw.startsWith('https://')) {
    return { text: '仅支持 https:// 开头的商品、店铺或活动链接，不接受短链或 HTTP 地址', bad: true }
  }
  try {
    const u = new URL(raw)
    if (u.searchParams.getAll('id').length > 1) {
      return { text: '检测到重复的商品 id 参数，请粘贴纯净商品详情链接', bad: true }
    }
    if (/^shop[0-9]+[.]taobao[.]com$/.test(u.hostname)||u.hostname==='mall.jd.com')return {text:'店铺首页 · 请核对店铺与经营授权'}
    if(u.hostname==='pro.jd.com')return {text:'京东活动页 · 请检查活动截止日期'}
    if (u.hostname === 'item.taobao.com' && u.pathname === '/item.htm' && /^\d+$/.test(u.searchParams.get('id') || '')) {
      return { text: '格式符合淘宝商品链接，点击「识别链接」完成服务端规范化' }
    }
    if (u.hostname === 'detail.tmall.com' && u.pathname === '/item.htm' && /^\d+$/.test(u.searchParams.get('id') || '')) {
      return { text: '格式符合天猫商品链接，点击「识别链接」完成服务端规范化' }
    }
    if (u.hostname === 'item.jd.com' && /^\/\d+\.html$/.test(u.pathname)) {
      return { text: '格式符合京东商品链接，点击「识别链接」完成服务端规范化' }
    }
    if (u.hostname === 'www.amazon.com' && /^\/dp\/[A-Za-z0-9]{10}(\/|$)/.test(u.pathname)) {
      return { text: '格式符合 Amazon 商品链接，点击「识别链接」完成服务端规范化' }
    }
    return { text: '暂未匹配常见模板，点击「识别链接」由服务端核验并规范化' }
  } catch {
    return { text: '链接格式有误，请输入完整 URL（例如 https://item.taobao.com/item.htm?id=789012345）', bad: true }
  }
}

const localUrlHint = computed(() => detectLocalPlatformHint(form.value.landing || ''))

function scrollToStep(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onLandingInput() {
  // 输入变动立即作废旧并发预览请求与旧解析结果，防止旧响应回写覆盖新输入
  previewSeq++
  lastPreviewInput = ''
  parsing.value = false
  if (parsed.value && parsed.value.landing !== String(form.value.landing || '').trim()) {
    parsed.value = null
  }
  parseError.value = ''
}

function applySample(url: string) {
  form.value.landing = url
  onLandingInput()
  void parseLanding(true)
}

async function parseLanding(force = false): Promise<boolean> {
  const raw = String(form.value.landing || '').trim()
  if (!raw) {
    previewSeq++
    parsed.value = null
    parseError.value = ''
    parsing.value = false
    return false
  }
  if (!force && parsed.value && (parsed.value.landing === raw || lastPreviewInput === raw)) {
    return true
  }
  const seq = ++previewSeq
  lastPreviewInput = raw
  parseError.value = ''
  parsed.value = null
  parsing.value = true
  try {
    const res = await props.api('console/preview', { landing: raw })
    // 竞态防护：仅最新序号且当前输入框未被用户改写时才采纳结果
    if (seq !== previewSeq || String(form.value.landing || '').trim() !== raw) {
      return false
    }
    const normalized = String(res.landing || raw)
    parsed.value = {
      landing: normalized,
      marketplace: String(res.marketplace || ''),
      externalId: String(res.externalId || '')
    }
    if (normalized !== raw) {
      form.value.landing = normalized
      lastPreviewInput = normalized
    }
    return true
  } catch (e: any) {
    if (seq !== previewSeq || String(form.value.landing || '').trim() !== raw) {
      return false
    }
    parseError.value = e?.message || '链接暂无法识别，请粘贴淘宝、天猫、京东或 Amazon 完整商品详情页'
    return false
  } finally {
    if (seq === previewSeq) {
      parsing.value = false
    }
  }
}

function unavailableImage(e: Event) {
  const img = e.target as HTMLImageElement
  img.alt = '待上传素材'
  img.src =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 112"><rect width="180" height="112" fill="#e8eef8"/><rect x="64" y="34" width="52" height="36" rx="6" fill="#cfdbee"/><circle cx="79" cy="48" r="5" fill="#7c92b6"/><path d="M68 66l14-14 11 10 8-7 11 11H68z" fill="#637ba3"/><text x="90" y="90" text-anchor="middle" font-size="11" fill="#4f6485">上传授权商品图后预览</text></svg>'
    )
}

async function onUpload(e: Event, field: 'image' | 'reelsImage') {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  formError.value = ''
  processing.value = true
  try {
    if (file.size > 8388608 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw Error('请选择 8 MB 以内的 JPG、PNG 或 WebP 素材')
    }
    const img = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const scale = Math.min(1, 1440 / Math.max(img.width, img.height))
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    img.close()
    for (const q of [0.88, 0.74, 0.59, 0.42]) {
      const encoded = canvas.toDataURL('image/jpeg', q)
      if (encoded.length < 950000) {
        form.value[field] = encoded
        const approxKb = Math.max(1, Math.round((encoded.length * 3) / 4 / 1024))
        if (field === 'image') imageMeta.value = { w: canvas.width, h: canvas.height, kb: approxKb }
        else reelsMeta.value = { w: canvas.width, h: canvas.height, kb: approxKb }
        draftImageOmitted.value = false
        saveDraftSilently()
        return
      }
    }
    throw Error('图片压缩后仍过大，请适当降低分辨率后重试')
  } catch (ex: any) {
    formError.value = ex?.name === 'InvalidStateError' ? '图片文件已损坏，请重新选择' : ex?.message || '素材处理失败'
  } finally {
    processing.value = false
  }
}

function clearImage(field: 'image' | 'reelsImage') {
  form.value[field] = ''
  if (field === 'image') imageMeta.value = null
  else reelsMeta.value = null
  saveDraftSilently()
}

function readDraftFromStorage(): Row | null {
  try {
    const raw = localStorage.getItem(draftKey.value)
    if (!raw) return null
    const parsedDraft = JSON.parse(raw)
    if (parsedDraft && typeof parsedDraft === 'object') return parsedDraft
  } catch {
    // ignore corrupt draft
  }
  return null
}

function saveDraftSilently(manual = false) {
  if (isResubmit.value) return
  // 若检测到历史草稿尚未被用户决定恢复/丢弃，且当前表单仍为空白初始态，不覆盖已有草稿
  const f = form.value
  const hasContent = Boolean(
    String(f.title || '').trim() || String(f.landing || '').trim() || f.image || f.reelsImage
  )
  if (!hasContent) {
    if (manual) draftWarning.value = '请先填写商品链接、标题或上传素材'
    return
  }
  if (savedDraftAvailable.value && !draftLoadedOnce.value) return

  const savedAt = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  const basePayload: Row = {
    retryId: lastPayloadFingerprint && lastPayloadFingerprint===computeFingerprint()?activeRequestId.value:undefined,
    title: f.title,
    category: f.category,
    landing: f.landing,
    store: f.store,
    mode: f.mode,
    price: f.price,
    daily: f.daily,
    budget: f.budget,
    startDate: f.startDate,
    endDate: f.endDate,
    media: f.media,
    declaration: f.declaration,
    imageMeta: imageMeta.value,
    reelsMeta: reelsMeta.value,
    savedAt
  }
  const serialized = JSON.stringify({ ...basePayload, image: f.image, reelsImage: f.reelsImage, imageOmitted: draftImageOmitted.value && !f.image })
  let textOnly = serialized.length >= 1800000
  if (!textOnly) {
    try {
      localStorage.setItem(draftKey.value, serialized)
    } catch {
      textOnly = true
    }
  }
  if (textOnly) {
    try {
      localStorage.setItem(draftKey.value, JSON.stringify({ ...basePayload, imageOmitted: true }))
    } catch {
      draftWarning.value = '本次未保存，请检查浏览器存储权限和可用空间'
      return
    }
  }
  draftWarning.value = textOnly ? '只保存了文字，恢复后需重新上传图片' : ''
  manualSave.value = manual
  lastAutoSavedAt.value = savedAt
  savedDraftTime.value = savedAt
}

function saveDraftManual() {
  if (savedDraftAvailable.value) {
    draftWarning.value = '请先恢复或丢弃之前的草稿，避免覆盖'
    return
  }
  draftLoadedOnce.value = true
  saveDraftSilently(true)
}

function restoreDraft() {
  draftWarning.value = ''
  const saved = readDraftFromStorage()
  if (!saved) {
    savedDraftAvailable.value = false
    return
  }
  draftLoadedOnce.value = true
  Object.assign(form.value, {
    title: saved.title || '',
    category: saved.category || 'audio',
    landing: saved.landing || '',
    store: saved.store || props.merchant?.name || props.owner?.name || '',
    image: saved.image || '',
    reelsImage: saved.reelsImage || '',
    mode: saved.mode || 'CPC',
    price: Number(saved.price || 0.5),
    daily: Number(saved.daily || 50),
    budget: Number(saved.budget || 200),
    startDate: saved.startDate || '',
    endDate: saved.endDate || '',
    media: saved.media || 'all',
    declaration: Boolean(saved.declaration),
    productId: 1
  })
  imageMeta.value = saved.imageMeta || null
  reelsMeta.value = saved.reelsMeta || null
  draftImageOmitted.value = Boolean(saved.imageOmitted && !saved.image)
  savedDraftAvailable.value = false
  lastAutoSavedAt.value = saved.savedAt || ''
  // Keep an unacknowledged submission id only when the entire saved creative was restored.
  lastPayloadFingerprint = ''
  if (!saved.imageOmitted && saved.image && /^[a-f0-9-]{36}$/i.test(saved.retryId||'')) {
    activeRequestId.value=saved.retryId
    lastPayloadFingerprint=computeFingerprint()
  }
  if (form.value.landing) {
    onLandingInput()
    void parseLanding(true)
  }
  restoredDraft.value = true
}

function discardDraft() {
  draftWarning.value = ''
  savedDraftAvailable.value = false
  draftImageOmitted.value = false
  lastAutoSavedAt.value = ''
  draftLoadedOnce.value = true
  try {
    localStorage.removeItem(draftKey.value)
  } catch {
    // ignore
  }
}

async function submitPlan() {
  if (submitting.value || processing.value) return
  formError.value = ''

  const rawLanding = String(form.value.landing || '').trim()
  if (!rawLanding) {
    formError.value = '请先粘贴淘宝、天猫、京东或 Amazon 商品链接'
    scrollToStep('nc-step-1')
    return
  }
  if (!parsed.value || parsed.value.landing !== rawLanding) {
    const ok = await parseLanding(true)
    if (!ok || !parsed.value) {
      formError.value = parseError.value || '请先确保商品链接通过平台规范化校验'
      scrollToStep('nc-step-1')
      return
    }
  }
  if (!String(form.value.store || '').trim()) {
    formError.value = '请填写推广店铺名称'
    scrollToStep('nc-step-1')
    return
  }
  if (!String(form.value.title || '').trim()) {
    formError.value = '请填写广告推广标题'
    scrollToStep('nc-step-2')
    return
  }
  if (!form.value.image) {
    formError.value = '请上传一张授权商品推广素材图片（JPG / PNG / WebP）'
    scrollToStep('nc-step-2')
    return
  }
  if (budgetMismatch.value) {
    formError.value = '日限额不能高于总预算，请调整预算设置'
    scrollToStep('nc-step-3')
    return
  }
  if (priceExceedsDaily.value) {
    formError.value = '单次点击出价不能高于每日预算上限'
    scrollToStep('nc-step-3')
    return
  }
  if (dateInvalid.value) {
    formError.value = '结束日期不能早于开始日期'
    scrollToStep('nc-step-3')
    return
  }
  if (!form.value.declaration) {
    formError.value = '请勾选推广权限与合规声明后再提交审核'
    scrollToStep('nc-step-3')
    return
  }

  submitting.value = true
  try {
    const requestId = ensureFreshRequestId()
    const payload: Row = {
      title: String(form.value.title).trim(),
      category: form.value.category,
      image: form.value.image,
      reelsImage: form.value.reelsImage || '',
      mode: form.value.mode,
      price: Number(form.value.price),
      daily: Number(form.value.daily),
      budget: Number(form.value.budget),
      startDate: form.value.startDate || '',
      endDate: form.value.endDate || '',
      media: form.value.media || 'all',
      landing: parsed.value.landing,
      store: String(form.value.store).trim(),
      previousId: props.initialPlan?.id || undefined,
      declaration: true,
      productId: 1,
      requestId
    }
    saveDraftSilently()
    await props.api('console/create', payload)
    if (!isResubmit.value) discardDraft()
    // 成功后重置指纹，防止后续再次操作复用本次 requestId
    lastPayloadFingerprint = ''
    emit('submitted', isResubmit.value ? '已按修改内容重新提交审核' : '推广计划已提交审核，审核通过后自动按预算投放')
  } catch (e: any) {
    formError.value = e?.message || '提交失败，请检查表单内容后重试'
  } finally {
    submitting.value = false
  }
}

watch(
  () => [
    form.value.title,
    form.value.category,
    form.value.landing,
    form.value.store,
    form.value.mode,
    form.value.price,
    form.value.daily,
    form.value.budget,
    form.value.startDate,
    form.value.endDate,
    form.value.media,
    form.value.declaration
  ],
  () => {
    saveDraftSilently()
  }
)

watch(
  () => form.value.media,
  (m) => {
    const target = props.availableMedia.find((x) => x.site === m)
    if (target?.creativeFormat === 'VERTICAL') previewFormat.value = 'reels'
    else if (target) previewFormat.value = 'news'
  }
)

onMounted(() => {
  const defaultStore = props.merchant?.shops?.find((x:Row)=>Number(x.enabled))?.name || props.merchant?.name || props.owner?.name || ''
  if (props.initialPlan?.id) {
    const p = props.initialPlan
    Object.assign(form.value, {
      title: p.title || '',
      category: p.category || 'audio',
      landing: p.landing || '',
      store: p.store || defaultStore,
      image: p.image || '',
      reelsImage: p.reelsImage || '',
      mode: p.mode || 'CPC',
      price: Number(p.price || 0.5),
      daily: Number(p.daily || 50),
      budget: Number(p.budget || 200),
      startDate: p.startDate || '',
      endDate: p.endDate || '',
      media: p.media || 'all',
      declaration: true,
      productId: 1
    })
    lastPayloadFingerprint = ''
    if (form.value.landing) void parseLanding(true)
  } else {
    form.value.store = defaultStore
    const saved = readDraftFromStorage()
    if (saved && (saved.title || saved.landing || saved.image)) {
      savedDraftAvailable.value = true
      savedDraftTime.value = saved.savedAt || ''
    } else {
      draftLoadedOnce.value = true
    }
  }
})
</script>

<template>
  <form class="nocode-form" @submit.prevent="submitPlan">
    <!-- Mobile & Desktop 3-Step Quick Progress Guide (Clickable anchors, zero forced step gating) -->
    <nav class="step-rail" aria-label="投放步骤进度">
      <button type="button" :class="['sr-item', { done: step1Done }]" @click="scrollToStep('nc-step-1')">
        <span class="sr-dot"><Check v-if="step1Done" /><template v-else>1</template></span>
        <span>链接核验</span>
      </button>
      <span class="sr-line" aria-hidden="true"></span>
      <button type="button" :class="['sr-item', { done: step2Done }]" @click="scrollToStep('nc-step-2')">
        <span class="sr-dot"><Check v-if="step2Done" /><template v-else>2</template></span>
        <span>创意预览</span>
      </button>
      <span class="sr-line" aria-hidden="true"></span>
      <button type="button" :class="['sr-item', { done: step3Done }]" @click="scrollToStep('nc-step-3')">
        <span class="sr-dot"><Check v-if="step3Done" /><template v-else>3</template></span>
        <span>预算送审</span>
      </button>
    </nav>

    <div v-if="restoredDraft" class="notice-banner draft" role="status">
      <Check />
      <div class="nb-copy">
        <strong>已恢复上次保存的推广草稿</strong>
        <small v-if="draftImageOmitted && !form.image">图片较大，请重新上传素材。</small>
      </div>
    </div>

    <!-- Reject Resubmit Banner -->
    <div v-if="isResubmit && initialPlan?.reason" class="notice-banner reject">
      <AlertCircle />
      <div class="nb-copy">
        <strong>上次审核驳回意见（计划 #{{ initialPlan.id }}）</strong>
        <p>{{ initialPlan.reason }}</p>
        <button v-if="areaNames[initialPlan.review_field]" type="button" class="btn sm" @click="correctField(initialPlan.review_field)">定位修改项 · {{areaNames[initialPlan.review_field]}}</button>
        <div v-if="resubmitChanges.length" class="change-tags">
          <span>本次已修改：</span>
          <em v-for="c in resubmitChanges" :key="c">{{ c }}</em>
        </div>
        <small v-else class="resub-tip">请根据驳回意见调整链接、素材或文案后再重新送审</small>
      </div>
    </div>

    <!-- Account-Isolated Multi-Restore Draft Banner -->
    <div v-else-if="savedDraftAvailable" class="notice-banner draft">
      <RotateCcw />
      <div class="nb-copy">
        <strong>发现本账号未提交草稿{{ savedDraftTime ? `（${savedDraftTime} 保存）` : '' }}</strong>
        <small>支持多次恢复，送审前草稿将持续保留在本账号下</small>
      </div>
      <div class="nb-acts">
        <button type="button" class="btn sm" @click="restoreDraft">恢复草稿</button>
        <button type="button" class="link" @click="discardDraft">丢弃</button>
      </div>
    </div>

    <!-- Step 1: External Product Landing Link -->
    <section id="nc-step-1" class="step-card">
      <div class="step-head">
        <span :class="['step-num', { done: step1Done }]">
          <Check v-if="step1Done" />
          <template v-else>1</template>
        </span>
        <div>
          <h4>推广链接与店铺信息</h4>
          <small>支持淘宝、天猫、京东、Amazon 商品页，以及指定店铺和活动链接</small>
        </div>
      </div>

      <label>
        商品、店铺或活动链接
        <div class="url-row">
          <div class="input">
            <Link2 />
            <input
              id="nc-fix-landing" v-model.trim="form.landing"
              type="url"
              required
              maxlength="400"
              placeholder="https://item.taobao.com/item.htm?id=123456789"
              @input="onLandingInput"
              @blur="parseLanding()"
            />
          </div>
          <button type="button" class="btn" :disabled="parsing || !form.landing" @click="parseLanding(true)">
            {{ parsing ? '识别中…' : '识别链接' }}
          </button>
        </div>
      </label>

      <div class="sample-bar">
        <span>支持示例：</span>
        <button type="button" class="chip-btn" @click="applySample('https://item.taobao.com/item.htm?id=789012345')">淘宝</button>
        <button type="button" class="chip-btn" @click="applySample('https://shop12345.taobao.com/')">淘宝店铺</button>
        <button type="button" class="chip-btn" @click="applySample('https://pro.jd.com/mall/active/Test123/index.html')">京东活动</button>
        <button type="button" class="chip-btn" @click="applySample('https://detail.tmall.com/item.htm?id=812345678')">天猫</button>
        <button type="button" class="chip-btn" @click="applySample('https://item.jd.com/100012345678.html')">京东</button>
        <button type="button" class="chip-btn" @click="applySample('https://www.amazon.com/dp/B08N5WRWNW')">Amazon</button>
      </div>

      <p v-if="parseError" class="inline-err" role="alert"><AlertCircle />{{ parseError }}</p>
      <div v-else-if="parsed" class="parsed-card">
        <div class="parsed-top">
          <span class="mp-badge"><CheckCircle2 />已识别 · {{ marketplaceName }}</span>
          <code class="ext-id">{{ parsed.externalId.startsWith('S-')?'店铺':parsed.externalId.startsWith('E-')?'活动':'商品' }}编号　{{ parsed.externalId }}</code>
          <a class="link" :href="parsed.landing" target="_blank" rel="noopener noreferrer">
            核验目标页 <ExternalLink />
          </a>
        </div>
        <div class="parsed-url">{{ parsed.landing }}</div>
        <small class="parsed-warn">
          <ShieldAlert />已去除冗余分享参数；尚未自动核验店铺归属，请确保您对该商品具备合法推广权限。
        </small>
      </div>
      <small v-else-if="localUrlHint.text" :class="['url-hint', { bad: localUrlHint.bad }]">
        {{ localUrlHint.text }}
      </small>

      <div class="pair">
        <label>
          推广店铺名称
          <div class="input">
            <Store />
            <input id="nc-fix-store" v-model.trim="form.store" list="owned-stores" required maxlength="60" placeholder="填写实际经营或代理的店铺名" />
            <datalist id="owned-stores"><option v-for="item in merchant?.shops?.filter((x:Row)=>Number(x.enabled))" :key="item.id" :value="item.name"/></datalist>
          </div>
          <small>可选择已有店铺，首次送审时自动建档。</small>
        </label>
        <label>
          兴趣定向类目
          <select v-model="form.category">
            <option v-for="(v, k) in categories" :key="k" :value="k">{{ v }}</option>
          </select>
        </label>
      </div>
    </section>

    <!-- Step 2: Creative & 3-Format Preview -->
    <section id="nc-step-2" tabindex="-1" class="step-card">
      <div class="step-head">
        <span :class="['step-num', { done: step2Done }]">
          <Check v-if="step2Done" />
          <template v-else>2</template>
        </span>
        <div>
          <h4>制作推广创意并实时预览</h4>
          <small>上传自有或已获授权的商品图，实时查看图文、竖版及博客横幅样式</small>
        </div>
      </div>

      <label>
        推广文案标题（{{ (form.title || '').length }} / 80）
        <input
          id="nc-fix-title" v-model.trim="form.title"
          maxlength="80"
          required
          placeholder="例如：轻量降噪无线耳机 · 通勤沉浸好声音"
        />
      </label>

      <div class="upload-row">
        <label :class="['upload-box', { filled: Boolean(form.image) }]">
          <span><Upload />{{ form.image ? '更换主素材（通用图文 / 横幅）' : '上传主素材（必填）' }}</span>
          <small v-if="processing">图片压缩处理中…</small>
          <small v-else-if="imageMeta" class="up-ok">
            已就绪 · {{ imageMeta.w }}×{{ imageMeta.h }} · 约 {{ imageMeta.kb }} KB
          </small>
          <small v-else-if="form.image" class="up-ok">已载入现有素材，可重新上传替换</small>
          <small v-else>JPG / PNG / WebP，≤ 8 MB，推荐 4:3 或 16:9 横图</small>
          <input type="file" :disabled="processing" accept="image/jpeg,image/png,image/webp" @change="onUpload($event, 'image')" />
        </label>

        <label :class="['upload-box optional', { filled: Boolean(form.reelsImage) }]">
          <span><Upload />{{ form.reelsImage ? '更换竖版素材' : '上传竖版素材（可选）' }}</span>
          <small v-if="reelsMeta" class="up-ok">
            竖版已就绪 · {{ reelsMeta.w }}×{{ reelsMeta.h }} · 约 {{ reelsMeta.kb }} KB
          </small>
          <small v-else-if="form.reelsImage" class="up-ok">已载入独立竖版图</small>
          <small v-else>推荐 9:16 竖图；未上传时短视频位自动沿用主素材</small>
          <input type="file" :disabled="processing" accept="image/jpeg,image/png,image/webp" @change="onUpload($event, 'reelsImage')" />
        </label>
      </div>

      <div v-if="form.image || form.reelsImage" class="asset-actions">
        <button v-if="form.image" type="button" class="link danger-link" @click="clearImage('image')">
          <Trash2 />移除主素材
        </button>
        <button v-if="form.reelsImage" type="button" class="link" @click="clearImage('reelsImage')">
          移除独立竖版图（回退主素材）
        </button>
      </div>

      <div v-if="draftImageOmitted && !form.image" class="inline-warn">
        <Info />上次草稿图片体积较大未写入本地缓存，请重新上传素材图片。
      </div>

      <PortraitTool v-if="form.image" :key="form.image.slice(-72)" :src="form.image" :replace="!!form.reelsImage" @apply="setPortrait"/>
      <div class="preview-shell">
        <div class="chartTitle">
          <b><Sparkles /> 多端广告预览</b>
          <div class="segment" role="tablist" aria-label="预览版式">
            <button type="button" :aria-pressed="previewFormat === 'news'" @click="previewFormat = 'news'">新闻图文</button>
            <button type="button" :aria-pressed="previewFormat === 'reels'" @click="previewFormat = 'reels'">视频竖版</button>
            <button type="button" :aria-pressed="previewFormat === 'banner'" @click="previewFormat = 'banner'">博客横幅</button>
          </div>
        </div>

        <div :class="['preview', previewFormat]">
          <img :src="previewImage" alt="广告预览素材" @error="unavailableImage" />
          <div class="pv-copy">
            <small>
              广告 · {{ form.store || merchant?.name || '个人商家' }}
              <template v-if="marketplaceName"> · {{ marketplaceName }}</template>
            </small>
            <h3>{{ form.title || '在这里实时预览您的商品推广标题' }}</h3>
            <span class="pv-cta">
              查看推广内容 <ArrowUpRight />
            </span>
          </div>
        </div>
        <small v-if="previewFormat === 'reels' && !form.reelsImage && form.image" class="pv-fallback">
          当前未单独上传竖版素材，短视频广告位将使用主素材自动适配展示。
        </small>
      </div>
    </section>

    <!-- Step 3: Budget, Schedule, Anti-Misspend Summary & Honest Attribution Scope -->
    <section id="nc-step-3" class="step-card">
      <div class="step-head">
        <span :class="['step-num', { done: step3Done }]">
          <Check v-if="step3Done" />
          <template v-else>3</template>
        </span>
        <div>
          <h4>预算设置与投放范围</h4>
          <small>
            当前模拟账户余额：<strong>¥{{ walletYuan.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</strong>
          </small>
        </div>
      </div>

      <div class="pair">
        <label>
          计费方式
          <select v-model="form.mode">
            <option value="CPC">CPC（按有效点击计费）</option>
            <option value="VCPM">VCPM（按每千次可见曝光计费）</option>
          </select>
        </label>
        <label>
          {{ form.mode === 'CPC' ? '单次点击出价（元）' : '千次可见曝光出价（元）' }}
          <input v-model.number="form.price" type="number" step="0.01" min="0.01" required />
        </label>
        <label>
          每日预算上限（元）
          <input v-model.number="form.daily" type="number" step="0.01" min="0.01" required />
        </label>
        <label>
          计划总预算（元）
          <input id="nc-fix-budget" v-model.number="form.budget" type="number" step="0.01" min="0.01" required />
        </label>
        <label>
          开始日期（可选）
          <input v-model="form.startDate" type="date" />
        </label>
        <label>
          结束日期（可选）
          <input v-model="form.endDate" type="date" />
        </label>
      </div>

      <label>
        投放发布商范围
        <select v-model="form.media">
          <option value="all">全部已启用发布商（按内容相关性匹配）</option>
          <option v-for="m in availableMedia" :key="m.site" :value="m.site">
            {{ m.name }} · {{ m.mediaType }}
          </option>
        </select>
      </label>

      <div v-if="budgetMismatch" class="inline-err" role="alert">
        <AlertCircle />每日预算上限不能超过计划总预算。
      </div>
      <div v-else-if="priceExceedsDaily" class="inline-err" role="alert">
        <AlertCircle />单次点击出价高于每日预算上限，请调低出价或提高日限额。
      </div>
      <div v-else-if="dateInvalid" class="inline-err" role="alert">
        <AlertCircle />结束日期不能早于开始日期，请检查排期。
      </div>
      <div v-if="walletWarning" class="inline-warn">
        <Info />{{ walletWarning }}
      </div>

      <div class="budget-box">
        <div class="bb-nums">
          <div>
            <small>预计每日计费上限</small>
            <strong>≤ {{ estimate.dailyCap }} {{ estimate.unitLabel }}</strong>
          </div>
          <div>
            <small>总预算可覆盖上限</small>
            <strong>≤ {{ estimate.totalCap }} {{ estimate.unitLabel }}</strong>
          </div>
        </div>
        <div class="bb-note">
          <Info />
          <span>
            仅为按出价换算的费用上限，不构成效果承诺。外链商品<strong>未接入站外转化追踪</strong>，报表仅提供聚量侧展示、可见曝光与有效点击，不虚构成交或回报率。
          </span>
        </div>
      </div>

      <!-- Anti-misspend final confirmation summary -->
      <div class="confirm-strip" aria-label="送审前核对摘要">
        <span><b>送审核对：</b></span>
        <span>{{ marketplaceName || '待识别平台' }} · {{ form.store || '未填店铺' }}</span>
        <span>{{ form.mode }} ¥{{ Number(form.price || 0).toFixed(2) }}</span>
        <span>日限 ¥{{ Number(form.daily || 0).toFixed(2) }} / 总 ¥{{ Number(form.budget || 0).toFixed(2) }}</span>
        <span>范围：{{ selectedMediaLabel }}</span>
      </div>

      <label class="decl-check">
        <input id="nc-fix-declaration" v-model="form.declaration" type="checkbox" required />
        <span>我确认对上述商品链接及上传图片享有合法推广权，同意审核通过后落地页不可擅自替换。</span>
      </label>
    </section>

    <p v-if="formError" class="error" role="alert">{{ formError }}</p>

    <div class="submit-foot">
      <div v-if="!isResubmit" role="status" class="auto-saved-note">
        <span v-if="draftWarning" class="error">{{ draftWarning }}</span>
        <span v-else-if="lastAutoSavedAt">{{ manualSave ? '推广草稿已保存，可再次恢复' : '本账号草稿已自动保存' }} · {{ lastAutoSavedAt }}</span>
      </div>
      <div class="submit-bar">
        <button v-if="!isResubmit" type="button" class="btn" :disabled="submitting" @click="saveDraftManual">
          <Save />保存草稿
        </button>
        <button
          type="submit"
          class="primary submit-main"
          :disabled="submitting || processing || budgetMismatch || priceExceedsDaily || dateInvalid"
        >
          {{ submitting ? '正在提交审核…' : isResubmit ? '确认修改并重新送审' : '预览无误并提交审核' }}
        </button>
      </div>
    </div>
  </form>
</template>

<style scoped>
.nocode-form {
  display: grid;
  gap: 15px;
  min-width: 0;
}

/* 3-Step Compact Progress Rail */
.step-rail {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border: 1px solid var(--line);
}
.sr-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--sub);
  padding: 3px 6px;
  border-radius: 8px;
  white-space: nowrap;
}
.sr-item:hover {
  background: var(--blue-soft);
  color: var(--blue);
}
.sr-item.done {
  color: var(--emerald);
}
.sr-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--surface-muted);
  border: 1px solid var(--line-strong);
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex: none;
}
.sr-item.done .sr-dot {
  background: var(--emerald);
  border-color: var(--emerald);
  color: #ffffff;
}
.sr-dot svg {
  width: 12px;
  height: 12px;
}
.sr-line {
  flex: 1;
  height: 1px;
  background: var(--line-strong);
  min-width: 8px;
}

.notice-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 13px;
}
.notice-banner.reject {
  background: var(--crimson-soft);
  border: 1px solid var(--crimson-border);
  color: var(--crimson);
}
.notice-banner.reject p {
  margin: 4px 0 0;
  color: var(--ink);
}
.change-tags {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 7px;
  font-size: 11.5px;
  color: var(--ink-2);
}
.change-tags em {
  font-style: normal;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--emerald-soft);
  color: var(--emerald);
  font-weight: 600;
}
.resub-tip {
  display: block;
  margin-top: 5px;
  font-size: 12px;
  color: var(--crimson);
}
.notice-banner.draft {
  background: var(--blue-soft);
  border: 1px solid var(--blue-border);
  color: var(--blue);
  flex-wrap: wrap;
  align-items: center;
}
.nb-copy {
  flex: 1;
  min-width: 170px;
}
.nb-copy strong {
  display: block;
  color: var(--ink);
}
.nb-acts {
  display: flex;
  align-items: center;
  gap: 10px;
}
.btn.sm {
  min-height: 32px;
  padding: 0 11px;
  font-size: 12.5px;
}

.step-card {
  display: grid;
  gap: 12px;
  padding: 16px;
  border-radius: 13px;
  background: var(--surface-subtle);
  border: 1px solid var(--line);
  min-width: 0;
  scroll-margin-top: 64px;
}
.step-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.step-num {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--blue);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex: none;
  margin-top: 2px;
}
.step-num.done {
  background: var(--emerald);
}
.step-num svg {
  width: 13px;
  height: 13px;
}
.step-head h4 {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink);
}
.step-head small {
  display: block;
  margin-top: 2px;
}
.nocode-form label {
  margin: 0;
}
.url-row {
  display: flex;
  gap: 8px;
  margin-top: 7px;
}
.url-row .input {
  flex: 1;
  min-width: 0;
}
.sample-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--sub);
}
.chip-btn {
  padding: 3px 9px;
  border-radius: 999px;
  background: #ffffff;
  border: 1px solid var(--line-strong);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
}
.chip-btn:hover {
  border-color: var(--blue);
  color: var(--blue);
  background: var(--blue-soft);
}
.url-hint {
  color: var(--sub);
}
.url-hint.bad {
  color: var(--amber);
  font-weight: 500;
}
.inline-err {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--crimson-soft);
  border: 1px solid var(--crimson-border);
  color: var(--crimson);
  font-size: 12.5px;
  font-weight: 500;
}
.inline-warn {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 11px;
  border-radius: 9px;
  background: var(--amber-soft);
  border: 1px solid var(--amber-border);
  color: var(--amber);
  font-size: 12.5px;
  line-height: 1.45;
}
.inline-warn svg {
  width: 15px;
  height: 15px;
  margin-top: 2px;
  flex: none;
}

.parsed-card {
  display: grid;
  gap: 7px;
  padding: 12px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid var(--emerald-border);
}
.parsed-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.mp-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--emerald-soft);
  color: var(--emerald);
  font-size: 12px;
  font-weight: 700;
}
.mp-badge svg {
  width: 14px;
  height: 14px;
}
.ext-id {
  font-family: var(--mono);
  font-size: 12px;
  background: var(--surface-muted);
  padding: 2px 7px;
  border-radius: 6px;
  color: var(--ink);
}
.parsed-top .link {
  margin-left: auto;
  font-size: 12px;
}
.parsed-url {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--ink-2);
  word-break: break-all;
}
.parsed-warn {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  color: var(--amber);
  font-size: 12px;
  line-height: 1.45;
}
.parsed-warn svg {
  width: 14px;
  height: 14px;
  margin-top: 2px;
}

.upload-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.upload-box {
  display: grid;
  gap: 6px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px dashed var(--line-strong);
  background: #ffffff;
  cursor: pointer;
}
.upload-box.filled {
  border-style: solid;
  border-color: var(--emerald-border);
  background: #f6fdf9;
}
.upload-box:hover {
  border-color: var(--blue);
  background: var(--blue-soft);
}
.upload-box span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.up-ok {
  color: var(--emerald);
  font-weight: 600;
}
.upload-box input[type='file'] {
  margin-top: 4px;
  max-width: 100%;
}
.asset-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  flex-wrap: wrap;
}
.danger-link {
  color: var(--crimson);
}

.preview-shell {
  display: grid;
  gap: 8px;
  padding: 12px;
  border-radius: 11px;
  background: #ffffff;
  border: 1px solid var(--line);
}
.preview-shell .chartTitle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.preview-shell .chartTitle b {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--ink);
}
.preview-shell .preview {
  margin: 2px 0 0;
}
.preview.banner {
  background: linear-gradient(115deg, #f8fbff 0%, #eef4ff 100%);
  border-color: var(--blue-border);
  padding: 10px 14px;
}
.preview.banner img {
  width: 72px;
  height: 54px;
  border-radius: 8px;
}
.pv-copy {
  min-width: 0;
  flex: 1;
}
.pv-cta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--blue);
}
.preview.reels .pv-cta {
  color: #93c5fd;
}
.pv-fallback {
  color: var(--sub);
  font-size: 12px;
}

.budget-box {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 11px;
  background: #ffffff;
  border: 1px solid var(--line);
}
.bb-nums {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.bb-nums strong {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  color: var(--ink);
}
.bb-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding-top: 9px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  line-height: 1.55;
  color: var(--sub);
}
.bb-note svg {
  width: 14px;
  height: 14px;
  color: var(--blue);
  margin-top: 2px;
}

.confirm-strip {
  display: flex;
  align-items: center;
  gap: 6px 12px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--blue-soft);
  border: 1px solid var(--blue-border);
  font-size: 12px;
  color: var(--ink-2);
}
.confirm-strip b {
  color: var(--blue);
}

.decl-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid var(--line-strong);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--ink-2);
  cursor: pointer;
}
.decl-check input {
  margin-top: 2px;
  flex: none;
}

.submit-foot {
  display: grid;
  gap: 8px;
}
.auto-saved-note {
  text-align: right;
  font-size: 11.5px;
  color: var(--sub);
}
.submit-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.submit-main {
  flex: 1;
  min-width: 180px;
}

@media (max-width: 600px) {
  .step-rail {
    padding: 8px 8px;
    gap: 4px;
  }
  .sr-item {
    font-size: 11.5px;
    padding: 2px 3px;
    gap: 4px;
  }
  .url-row {
    flex-direction: column;
  }
  .url-row .btn {
    width: 100%;
  }
  .upload-row,
  .bb-nums {
    grid-template-columns: 1fr;
  }
  .step-card {
    padding: 13px;
  }
  .auto-saved-note {
    text-align: left;
  }
  .submit-bar {
    flex-direction: column-reverse;
  }
  .submit-bar > button {
    width: 100%;
  }
}
[id^=nc-fix-]:focus,#nc-step-2:focus{outline:3px solid #2563eb;outline-offset:3px}
</style>
