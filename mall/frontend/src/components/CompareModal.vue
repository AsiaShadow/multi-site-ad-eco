<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from './Icon.vue'
import {
  clearCompare,
  closeComparePanel,
  compareStore,
  removeCompareItem
} from '../stores/compare'
import { notify, refreshCart, reportBehaviorIfAllowed, session } from '../stores/session'

interface SpecGroup {
  name: string
  values: string[]
}

interface CompareRow {
  key: string
  label: string
  values: string[]
  isDiff: boolean
  bestIndexes?: number[]
}

function parseSpecs(p: Product): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    const arr = JSON.parse(p.specsJson || '[]') as SpecGroup[]
    if (Array.isArray(arr)) {
      for (const g of arr) {
        if (g?.name && Array.isArray(g.values)) {
          out[g.name] = g.values.join(' / ')
        }
      }
    }
  } catch {
    // ignore malformed specsJson
  }
  return out
}

function stockText(p: Product): string {
  if (p.status !== 'ON_SALE') return '已下架'
  if (p.stock <= 0) return '暂时缺货'
  if (p.stock <= 50) return `库存紧张（余 ${p.stock} 件）`
  return `现货充足（${p.stock} 件）`
}

const choice=ref<Record<number,number>>({})
function variants(p:Product){
  try{
    const g=JSON.parse(p.specsJson||'[]')[0]
    if(!g?.options)return []
    return g.options.map((o:{extra:number;stock:number},i:number)=>({...o,label:g.name+':'+g.values[i]}))
  }catch{return []}
}
const selectedProducts=computed(()=>compareStore.products.map(p=>{
 const opt=variants(p)[choice.value[p.id]||0]
 if(!opt)return p
 return {...p,price:p.price+opt.extra,priceCents:p.priceCents+100*opt.extra,
 originalPrice:p.originalPrice+opt.extra,originalPriceCents:p.originalPriceCents+100*opt.extra,
 stock:Math.min(p.stock,opt.stock),subtitle:opt.label}
}))
const budget = ref('')
const baseline = ref(0)
const ceiling = computed(() => /^\d{1,8}(?:\.\d{1,2})?$/.test(budget.value.trim())
  ? Math.round(Number(budget.value) * 100) : null)
const inStock = (p:Product) => p.status === 'ON_SALE' && p.stock > 0
const within = computed(() => selectedProducts.value.filter(p => inStock(p) && ceiling.value != null && p.priceCents <= ceiling.value))
const anchor = computed(() => selectedProducts.value.find(p => p.id === baseline.value && inStock(p)))
function difference(p:Product) {
  if (!inStock(p)) return '暂不可购'
  if (anchor.value) {
    const delta=p.priceCents-anchor.value.priceCents
    return delta===0 ? '与基准同价' : (delta>0?'贵 ':'省 ')+'¥'+(Math.abs(delta)/100).toLocaleString('zh-CN')
  }
  return '设为基准'
}
watch(()=>compareStore.accountId,()=>{ choice.value={};budget.value='';baseline.value=0 })
watch(anchor,p=>{if (!p) baseline.value=0})
const range=computed(()=>{
 const prices=selectedProducts.value.filter(p=>p.status==='ON_SALE'&&p.stock>0).map(p=>p.priceCents)
 return prices.length>=2?(Math.max(...prices)-Math.min(...prices))/100:0
})
const rows = computed<CompareRow[]>(() => {
  const list = selectedProducts.value
  if (list.length === 0) return []

  const minPrice = Math.min(...list.filter(p=>p.status==='ON_SALE'&&p.stock>0).map((p) => p.priceCents))
  const maxRating = Math.max(...list.map((p) => p.rating))
  const maxSales = Math.max(...list.map((p) => p.salesCount))

  const base: CompareRow[] = [
    {
      key: 'price',
      label: '当前售价',
      values: list.map((p) => `¥${p.price.toLocaleString('zh-CN')}`),
      isDiff: new Set(list.map((p) => p.priceCents)).size > 1,
      bestIndexes: list.map((p, i) => (p.stock>0&&p.status==='ON_SALE'&&p.priceCents === minPrice ? i : -1)).filter((i) => i >= 0)
    },
    {
      key: 'savings',
      label: '原价与优惠',
      values: list.map((p) => {
        if (!p.originalPriceCents || p.originalPriceCents <= p.priceCents) return '官方直供价'
        const diff = (p.originalPriceCents - p.priceCents) / 100
        return `原价 ¥${p.originalPrice.toLocaleString('zh-CN')}（省 ¥${diff.toLocaleString('zh-CN')}）`
      }),
      isDiff: new Set(list.map((p) => `${p.originalPriceCents}-${p.priceCents}`)).size > 1
    },
    {
      key: 'category',
      label: '所属品类',
      values: list.map((p) => CATEGORY_LABELS[p.category] || p.category),
      isDiff: new Set(list.map((p) => p.category)).size > 1
    },
    {
      key: 'status',
      label: '销售与库存',
      values: list.map((p) => stockText(p)),
      isDiff: new Set(list.map((p) => stockText(p))).size > 1
    },
    {
      key: 'rating',
      label: '综合评分',
      values: list.map((p) => `${p.rating.toFixed(1)} 分`),
      isDiff: new Set(list.map((p) => p.rating.toFixed(1))).size > 1,
      bestIndexes: list.map((p, i) => (p.rating === maxRating ? i : -1)).filter((i) => i >= 0)
    },
    {
      key: 'sales',
      label: '累计销量',
      values: list.map((p) => `${p.salesCount.toLocaleString('zh-CN')} 件`),
      isDiff: new Set(list.map((p) => p.salesCount)).size > 1,
      bestIndexes: list.map((p, i) => (p.salesCount === maxSales ? i : -1)).filter((i) => i >= 0)
    },
    {
      key: 'tags',
      label: '核心亮点',
      values: list.map((p) => (p.tagList?.length ? p.tagList.join(' · ') : '严选好物')),
      isDiff: new Set(list.map((p) => (p.tagList || []).join(','))).size > 1
    }
  ]

  // 动态提取 specsJson 中的所有规格维度
  const specMaps = list.map(parseSpecs)
  const specNames = Array.from(new Set(specMaps.flatMap((m) => Object.keys(m))))
  for (const name of specNames) {
    const vals = specMaps.map((m) => m[name] || '—')
    base.push({
      key: `spec-${name}`,
      label: `可选${name}`,
      values: vals,
      isDiff: new Set(vals).size > 1
    })
  }

  return base
})

const visibleRows = computed(() =>
  compareStore.onlyDiff ? rows.value.filter((r) => r.isDiff) : rows.value
)

const diffCount = computed(() => rows.value.filter((r) => r.isDiff).length)

async function quickAddCart(p: Product) {
  if (p.status !== 'ON_SALE' || p.stock <= 0) {
    notify(p.status !== 'ON_SALE' ? '该商品已下架' : '该商品暂时缺货', 'info')
    return
  }
  if (session.me.id <= 0) {
    closeComparePanel()
    session.authOpen = true
    notify('请先登录后再加入购物袋', 'info')
    return
  }
  try {
    let defaultSpec = '标准款'
    try {
      const parsed = JSON.parse(p.specsJson || '[]') as SpecGroup[]
      if (Array.isArray(parsed) && parsed.length > 0) {
        defaultSpec = parsed
          .filter((g) => g.values?.length)
          .map((g) => `${g.name}:${g.values[0]}`)
          .join(' / ')
      }
    } catch {
      // keep default
    }
    await api.addToCart(p.id, variants(p)[choice.value[p.id]||0]?.label||defaultSpec||'标准款',1)
    await refreshCart()
    notify(`已加入购物袋：${p.title}`, 'success')
    reportBehaviorIfAllowed(p.id, p.category, 'ADD_CART')
  } catch (e: any) {
    notify(e.message || '加入购物袋失败', 'error')
  }
}

async function quickToggleFav(p: Product) {
  if (session.me.id <= 0) {
    closeComparePanel()
    session.authOpen = true
    notify('请先登录后收藏商品', 'info')
    return
  }
  try {
    const res = await api.toggleFavorite(p.id)
    const source=compareStore.products.find(it=>it.id===p.id)
    if(source)source.favorited=res.favorited
    notify(res.favorited ? `已收藏「${p.title}」` : '已取消收藏', res.favorited ? 'success' : 'info')
    if (res.favorited) reportBehaviorIfAllowed(p.id, p.category, 'FAVORITE')
  } catch (e: any) {
    notify(e.message || '收藏失败', 'error')
  }
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img && !img.dataset.fallback) {
    img.dataset.fallback = '1'
    img.src = '/mall/images/prod-1-shoe.jpg'
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && compareStore.panelOpen) {
    closeComparePanel()
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <div v-if="compareStore.panelOpen" class="cmp-mask" @click.self="closeComparePanel">
    <section class="compare-panel card" role="dialog" aria-modal="true" aria-label="商品参数对比">
      <header class="cmp-head">
        <div class="head-left">
          <span class="head-ico"><Icon name="compare" :size="18" /></span>
          <div>
            <h2>商品规格与价格对比</h2>
            <p>
              当前账号对比栏共 {{ compareStore.products.length }} 件商品 · 共发现 {{ diffCount }} 项参数差异
            </p>
          </div>
        </div>

        <div class="head-right">
          <label class="diff-toggle">
            <input v-model="compareStore.onlyDiff" type="checkbox" />
            <span>只看差异</span>
          </label>
          <button type="button" class="btn btn-ghost btn-sm" @click="clearCompare">清空全部</button>
          <button type="button" class="close-btn" aria-label="关闭对比" @click="closeComparePanel">
            <Icon name="close" :size="16" />
          </button>
        </div>
      </header>

      <div v-if="compareStore.loading" class="cmp-state">正在同步最新实时售价、库存与规格参数…</div>

      <div v-else-if="compareStore.products.length < 2" class="cmp-state">
        <Icon name="compare" :size="26" />
        <h3>至少需要 2 件商品才能展开对比</h3>
        <p>可返回首页、商品详情或浏览足迹继续加入待对比商品（支持 2–4 件）。</p>
        <button type="button" class="btn btn-primary btn-sm" @click="closeComparePanel">继续挑选商品</button>
      </div>

      <div v-else class="cmp-body">
        <div class="budget-tools">
          <label>单件预算 <span>¥</span><input aria-label="单件预算" inputmode="decimal" maxlength="11" placeholder="不限" v-model="budget" :aria-invalid="!!budget && ceiling===null"></label>
          <span role="status">{{ !budget ? '选一件作基准，查看差价' : ceiling===null ? '请输入金额，最多两位小数' : within.length+' 件可购且在预算内' }}</span>
          <button v-if="budget || anchor" @click="budget='';baseline=0">重置</button>
        </div>
        <div class="cmp-scroll">
          <table class="cmp-table" :style="{'--cols':selectedProducts.length}">
            <thead>
              <tr>
                <th class="col-label">对比维度<small class="spread" v-if="range">可购差价<br/>¥{{range.toLocaleString()}}</small></th>
                <th v-for="p in selectedProducts" :key="p.id" class="col-prod">
                  <div class="prod-head">
                    <button
                      type="button"
                      class="rm-col"
                      title="移出对比"
                      :aria-label="`移出 ${p.title}`"
                      @click="removeCompareItem(p.id)"
                    >
                      <Icon name="close" :size="13" />
                    </button>
                    <router-link :to="`/product/${p.id}`" class="p-thumb-wrap" @click="closeComparePanel">
                      <img :src="p.coverImage" :alt="p.title" class="p-thumb" @error="onImgError" />
                      <span v-if="p.status !== 'ON_SALE'" class="off-pill">已下架</span>
                    </router-link>
                    <router-link :to="`/product/${p.id}`" class="p-name" @click="closeComparePanel">
                      {{ p.title }}
                    </router-link>
                    <select v-if="variants(p).length" class="variant-choice" :aria-label="p.title+' 规格'" :value="choice[p.id]||0" @change="choice[p.id]=Number(($event.target as HTMLSelectElement).value)">
                      <option v-for="(o,i) in variants(p)" :key="o.label" :value="i" :disabled="!o.stock">{{o.label}} · ¥{{(compareStore.products.find(x=>x.id===p.id)?.price||0)+o.extra}}</option>
                    </select><div v-else class="p-sub">{{p.subtitle}}</div>
                    <div class="price-guide">
                      <strong>¥{{p.price.toLocaleString('zh-CN')}}</strong>
                      <small v-if="ceiling!==null && inStock(p)" :class="{over:p.priceCents>ceiling}">{{p.priceCents>ceiling?'超 ¥'+((p.priceCents-ceiling)/100).toLocaleString('zh-CN'):'预算内'}}</small>
                      <button :aria-pressed="anchor?.id===p.id" :disabled="!inStock(p)" :aria-label="'以'+p.title+'为基准'" @click="baseline=baseline===p.id?0:p.id">
                        {{ anchor?.id===p.id ? '✓ 当前基准' : difference(p) }}
                      </button>
                    </div>
                    <div class="p-acts">
                      <button
                        type="button"
                        class="btn btn-accent btn-sm"
                        :disabled="p.status !== 'ON_SALE' || p.stock <= 0"
                        @click="quickAddCart(p)"
                      >
                        <Icon name="bag" :size="13" />
                        <span>{{ p.status !== 'ON_SALE' ? '已下架' : p.stock <= 0 ? '缺货' : '加购' }}</span>
                      </button>
                      <button
                        type="button"
                        class="btn btn-outline btn-sm"
                        :aria-label="p.favorited ? '取消收藏' : '收藏'"
                        @click="quickToggleFav(p)"
                      >
                        <Icon :name="p.favorited ? 'heart-fill' : 'heart'" :size="13" />
                      </button>
                    </div>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="visibleRows.length === 0">
                <td :colspan="compareStore.products.length + 1" class="no-diff">
                  所选商品在当前展示的维度上完全一致
                </td>
              </tr>
              <tr
                v-for="row in visibleRows"
                :key="row.key"
                :class="['cmp-tr', { 'is-diff': row.isDiff }]"
              >
                <th class="row-name">
                  <span>{{ row.label }}</span>
                  <span v-if="row.isDiff" class="diff-dot" title="该项存在差异">差异</span>
                </th>
                <td
                  v-for="(val, idx) in row.values"
                  :key="`${row.key}-${idx}`"
                  :class="['row-val', { 'is-best': row.isDiff && row.bestIndexes?.includes(idx), 'price-val': row.key === 'price' }]"
                >
                  <span class="num">{{ val }}</span>
                  <span
                    v-if="row.isDiff && row.bestIndexes?.includes(idx)"
                    class="best-tag"
                  >
                    {{ row.key === 'price' ? '更优价' : row.key === 'rating' ? '高口碑' : '热销' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.budget-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 18px;background:#f8f7f4;color:var(--ink-2);font-size:13px}
.budget-tools label{display:flex;align-items:center;gap:5px}
.budget-tools input{width:96px;padding:7px 8px;font-size:14px;background:white;border:1px solid var(--border-strong);border-radius:8px}
.budget-tools button,.price-guide button{border:1px solid var(--border);border-radius:8px;cursor:pointer;background:white;padding:7px 9px;color:var(--ink);font:inherit}
.budget-tools button{margin-left:auto}
.price-guide{display:flex;align-items:center;justify-content:center;gap:4px 8px;flex-wrap:wrap;font-size:12px;width:100%}
.price-guide strong{font-size:16px;color:var(--accent)}
.price-guide small{color:var(--emerald);font-size:12px}
.price-guide small.over{color:var(--accent)}
.price-guide button{width:100%;max-width:210px}
.price-guide button[aria-pressed=true]{background:var(--ink);color:white}
.price-guide button:disabled{cursor:default;opacity:.6}
@media(max-width:720px){.budget-tools{padding:8px 12px;gap:8px;font-size:12px}.budget-tools input{width:74px}.price-guide button{padding:8px 3px}.head-left p{display:none}.compare-panel{min-width:0}.cmp-mask{grid-template-columns:minmax(0,1fr)}}
.cmp-mask {
  position: fixed;
  inset: 0;
  background: rgba(20, 21, 23, 0.6);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  z-index: 110;
  padding: 18px;
}
.compare-panel {
  width: min(1140px, 100%);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--shadow-lg);
}
.cmp-head {
  padding: 18px 22px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.head-left { display: flex; align-items: center; gap: 12px; }
.head-ico {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  background: var(--ink);
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.cmp-head h2 { font-size: 18px; font-weight: 800; line-height: 1.2; }
.cmp-head p { font-size: 12.5px; color: var(--ink-3); margin-top: 2px; }

.head-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.diff-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--surface-muted);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.diff-toggle input { accent-color: var(--ink); cursor: pointer; }
.close-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: none;
  background: var(--surface-soft);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.close-btn:hover { background: var(--border); color: var(--ink); }

.cmp-state {
  padding: 58px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--ink-2);
}
.cmp-state h3 { color: var(--ink); font-size: 16px; }
.cmp-state p { font-size: 13px; color: var(--ink-3); }

.cmp-body { min-height:0; flex: 1; overflow: hidden; display: flex; flex-direction: column; }
.cmp-scroll { overflow: auto; flex: 1; }

.cmp-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  min-width: 640px;
}
.col-label {
  width: 148px;
  text-align: left;
  padding: 16px 18px;
  background: var(--surface-muted);
  border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  font-size: 12.5px;
  color: var(--ink-3);
  vertical-align: bottom;
}
.col-prod {
  padding: 16px 14px;
  border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  vertical-align: top;
  text-align: left;
  background: #fff;
}
.col-prod:last-child { border-right: none; }

.prod-head { position: relative; display: flex; flex-direction: column; gap: 8px; }
.rm-col {
  position: absolute;
  right: 0;
  top: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.94);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 2;
}
.rm-col:hover { color: var(--accent); border-color: var(--accent); }
.p-thumb-wrap {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface-soft);
}
.p-thumb { width: 100%; height: 100%; object-fit: cover; }
.off-pill {
  position: absolute;
  left: 8px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(20, 21, 23, 0.84);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.p-name {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.p-name:hover { color: var(--accent); }
.p-sub {
  font-size: 11.5px;
  color: var(--ink-3);
  font-weight: 400;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.p-acts { display: flex; gap: 6px; margin-top: 2px; }

.cmp-tr th,
.cmp-tr td {
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  font-size: 13px;
  vertical-align: middle;
}
.cmp-tr td:last-child { border-right: none; }
.row-name {
  text-align: left;
  background: var(--surface-muted);
  color: var(--ink-2);
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.cmp-tr.is-diff td { background: #fffcf7; }
.diff-dot {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--amber-soft);
  color: var(--amber);
  font-weight: 700;
}
.row-val { color: var(--ink); line-height: 1.45; }
.price-val { font-size: 17px; font-weight: 800; color: var(--accent); }
.is-best { font-weight: 700; }
.best-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--emerald-soft);
  color: var(--emerald);
  font-size: 10.5px;
  font-weight: 700;
  vertical-align: middle;
}
.no-diff { text-align: center; padding: 36px; color: var(--ink-3); }

@media (max-width: 720px) {
  .cmp-mask { padding: 8px; }
  .cmp-head { padding: 14px; }
}
</style>

<style scoped>
.variant-choice{border:1px solid var(--border);width:100%;max-width:210px;font-size:12px;background:#faf9f6;padding:7px 3px;border-radius:7px;color:inherit;margin:6px 0}.spread{display:block;margin-top:12px;line-height:1.6;color:var(--accent)}
</style>
<style scoped>
@media(max-width:720px){
 .cmp-table{min-width:calc(76px + 139px * var(--cols))}
 .cmp-head{padding:12px;gap:8px}.cmp-head h2{font-size:15px}
 .col-label{width:76px;padding:10px 7px}.col-prod{padding:10px 6px}
 .prod-head{gap:6px}.p-thumb-wrap{aspect-ratio:1.25}
 .p-acts{gap:4px;flex-wrap:wrap}.p-acts .btn{font-size:12px;padding:5px 7px}
 .p-name{font-size:12px;line-height:1.5}.variant-choice{font-size:11px;max-width:100%;margin:0}
 .cmp-tr th,.cmp-tr td{padding:9px 6px;font-size:12px;overflow-wrap:anywhere}
 .row-name{display:table-cell}.diff-dot,.best-tag{display:block;width:max-content;margin-top:4px}
 .row-name,.col-label{position:sticky;left:0;z-index:1;background:#f7f6f3}
}
</style>