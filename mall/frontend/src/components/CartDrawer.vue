<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api } from '../api/client'
import Icon from './Icon.vue'
import { notify, refreshCart, session } from '../stores/session'

const checkingOut = ref(false)
const busyItemId = ref<number | null>(null)

const invalidItems = computed(() =>
  session.cart.items.filter((it) => it.status !== 'ON_SALE' || it.stock <= 0 || it.quantity > it.stock)
)

const skipped=ref<number[]>([])
const eligible=computed(()=>session.cart.items.filter(it=>!invalidItems.value.includes(it)))
const selected=computed(()=>eligible.value.filter(it=>!skipped.value.includes(it.id)))
const validCount=computed(()=>selected.value.reduce((n,x)=>n+x.quantity,0))
const total=computed(()=>selected.value.reduce((n,x)=>n+x.subtotalCents,0)/100)
const confirm=ref<'checkout'|'clear'|'invalid'|''>('')
const busy=computed(()=>checkingOut.value||busyItemId.value!==null)
watch([()=>session.cartOpen,()=>session.me.id],()=>{confirm.value='';skipped.value=[]})
function toggle(id:number){
  skipped.value=skipped.value.includes(id)?skipped.value.filter(x=>x!==id):[...skipped.value,id]
}
async function submit(){
  if(busy.value)return
  const action=confirm.value
  confirm.value=''
  if(action==='clear')await clearAll()
  else if(action==='invalid')await cleanInvalid()
  else if(action==='checkout')await checkout()
}
async function updateQty(cartId: number, qty: number, maxStock: number) {
  if (qty > maxStock) {
    notify(`当前库存仅余 ${maxStock} 件`, 'info')
    return
  }
  busyItemId.value = cartId
  try {
    session.cart = await api.updateCartItem(cartId, qty)
  } catch (e: any) {
    notify(e.message || '更新数量失败', 'error')
  } finally {
    busyItemId.value = null
  }
}

async function remove(cartId: number) {
  busyItemId.value = cartId
  try {
    session.cart = await api.removeCartItem(cartId)
    notify('已移出购物袋', 'info')
  } catch (e: any) {
    notify(e.message || '移除失败', 'error')
  } finally {
    busyItemId.value = null
  }
}

async function cleanInvalid() {
  checkingOut.value = true
  try {
    for (const it of invalidItems.value) {
      if (it.status !== 'ON_SALE' || it.stock <= 0) {
        session.cart = await api.removeCartItem(it.id)
      } else if (it.quantity > it.stock) {
        session.cart = await api.updateCartItem(it.id, it.stock)
      }
    }
    notify('已自动清理或调整失效库存商品', 'success')
  } catch (e: any) {
    notify(e.message || '清理失败', 'error')
  } finally {
    checkingOut.value = false
  }
}

async function clearAll() {
  checkingOut.value = true
  try {
    session.cart = await api.clearCart()
    notify('已清空购物袋', 'info')
  } catch (e: any) {
    notify(e.message || '清空失败', 'error')
  } finally {
    checkingOut.value = false
  }
}

async function checkout() {
  if(!selected.value.length)return
  checkingOut.value=true
  try {
    session.cart=await api.simulateCart(selected.value)
    skipped.value=[]
    notify('模拟结算完成，未产生实际扣款','success')
  } catch (e: any) {
    notify(e.message || '提交失败', 'error');await refreshCart()
  } finally {
    checkingOut.value = false
  }
}
</script>

<template>
  <div v-if="session.cartOpen" class="drawer-mask" @click.self="session.cartOpen = false">
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="购物袋">
      <div class="drawer-head">
        <div class="head-title">
          <Icon name="bag" :size="18" />
          <h3>购物袋</h3>
          <span class="head-count num">{{ session.cart.totalCount }}</span>
        </div>
        <div class="head-right">
          <button
            v-if="session.cart.items.length > 0"
            type="button"
            class="clear-btn"
            :disabled="busy"
            @click="confirm='clear'"
          >
            清空
          </button>
          <button type="button" class="close-btn" aria-label="关闭购物袋" @click="session.cartOpen = false">
            <Icon name="close" :size="16" />
          </button>
        </div>
      </div>

      <div v-if="session.me.id <= 0" class="empty-state">
        <span class="empty-ico"><Icon name="bag" :size="28" /></span>
        <h4>登录后同步购物袋</h4>
        <p>跨设备保存心仪装备与已选尺码规格</p>
        <button type="button" class="btn btn-primary btn-sm" @click="session.cartOpen = false; session.authOpen = true">
          立即登录
        </button>
      </div>

      <div v-else-if="session.cart.items.length === 0" class="empty-state">
        <span class="empty-ico"><Icon name="bag" :size="28" /></span>
        <h4>购物袋空空如也</h4>
        <p>逛逛星选精品馆，挑选陪伴下一段旅程的旗舰装备</p>
        <button type="button" class="btn btn-outline btn-sm" @click="session.cartOpen = false">继续浏览</button>
      </div>

      <template v-else>
        <div v-if="invalidItems.length > 0" class="invalid-banner">
          <div class="inv-text">
            <Icon name="alert" :size="15" />
            <span>{{ invalidItems.length }} 件商品已下架或超过当前库存</span>
          </div>
          <button type="button" class="inv-btn" :disabled="busy" @click="confirm='invalid'">一键处理</button>
        </div>

        <div class="pick-bar" v-if="eligible.length">
          <label><input type="checkbox" :checked="selected.length===eligible.length" :indeterminate="!!selected.length&&selected.length<eligible.length" @change="skipped=selected.length===eligible.length?eligible.map(it=>it.id):[]" :disabled="busy">全选可购商品</label>
          <span>已选 {{selected.length}} / {{eligible.length}} 款</span>
        </div>
        <div class="drawer-body" :inert="!!confirm">
          <div
            v-for="item in session.cart.items"
            :key="item.id"
            :class="['cart-row', { invalid: item.status !== 'ON_SALE' || item.stock <= 0 }]"
          >
            <input class="line-pick" type="checkbox" :aria-label="'选中 '+item.title+' '+item.specLabel" :disabled="busy||!eligible.includes(item)" :checked="selected.includes(item)" @change="toggle(item.id)">
            <router-link :to="`/product/${item.productId}`" class="thumb-link" @click="session.cartOpen = false">
              <img :src="item.coverImage" :alt="item.title" class="thumb" />
              <span v-if="item.status !== 'ON_SALE'" class="thumb-mask">已下架</span>
              <span v-else-if="item.stock <= 0" class="thumb-mask">缺货</span>
            </router-link>
            <div class="info">
              <router-link :to="`/product/${item.productId}`" class="title" @click="session.cartOpen = false">
                {{ item.title }}
              </router-link>
              <div class="spec-line">
                <span class="spec">{{ item.specLabel || '标准规格' }}</span>
                <span v-if="item.status !== 'ON_SALE'" class="warn-tag">已下架</span>
                <span v-else-if="item.stock <= 0" class="warn-tag">暂时缺货</span>
                <span v-else-if="item.quantity > item.stock" class="warn-tag">库存仅余 {{ item.stock }} 件</span>
                <span v-else-if="item.stock <= 30" class="low-tag">余 {{ item.stock }} 件</span>
              </div>
              <div class="row-bottom">
                <div class="price-box">
                  <strong class="price num">¥{{ item.price.toLocaleString('zh-CN') }}</strong>
                  <span v-if="item.quantity > 1" class="sub-total num">
                    小计 ¥{{ (item.subtotalCents / 100).toLocaleString('zh-CN') }}
                  </span>
                </div>
                <div class="stepper">
                  <button
                    type="button"
                    :disabled="busy||item.quantity<=1"
                    aria-label="减少数量"
                    @click="updateQty(item.id, item.quantity - 1, item.stock)"
                  >
                    <Icon name="minus" :size="12" />
                  </button>
                  <span class="num">{{ item.quantity }}</span>
                  <button
                    type="button"
                    :disabled="busy || item.status !== 'ON_SALE' || item.quantity >= item.stock"
                    aria-label="增加数量"
                    @click="updateQty(item.id, item.quantity + 1, item.stock)"
                  >
                    <Icon name="plus" :size="12" />
                  </button>
                </div>
                <button
                  type="button"
                  class="del-btn"
                  :disabled="busy"
                  aria-label="移除商品"
                  @click="remove(item.id)"
                >
                  <Icon name="trash" :size="14" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="drawer-foot">
          <div class="perk-line">
            <Icon name="shield" :size="13" />
            <span>演示购物袋 · 仅处理勾选商品，不产生实际扣款</span>
          </div>
          <div class="sum-line">
            <span>合计（已选 {{ validCount }} 件）</span>
            <strong class="sum-price num">¥{{ total.toLocaleString('zh-CN', { minimumFractionDigits: 2 }) }}</strong>
          </div>
          <button
            type="button"
            class="btn btn-accent full"
            v-if="!confirm" :disabled="busy||!validCount"
            @click="confirm='checkout'"
          >
            {{ checkingOut ? '提交中…' : validCount ? '核对并结算' : '请选择可购商品' }}
          </button>
          <section class="review-cart" v-if="confirm" role="alertdialog" aria-label="确认购物袋操作" @keydown.esc.stop="confirm=''">
           <strong>{{confirm==='clear'?'确认清空整个购物袋？':confirm==='invalid'?'移除无货商品并调整超量商品？':'确认模拟结算这 '+validCount+' 件商品？'}}</strong>
           <div v-if="confirm==='checkout'" class="review-lines"><p v-for="i in selected" :key="i.id">{{i.title}} · {{i.specLabel}} × {{i.quantity}}</p></div>
           <div><button class="btn btn-outline" @click="confirm=''">取消</button>
           <button class="btn btn-accent" @click="submit">{{confirm==='checkout'?'确认模拟结算':'确认处理'}}</button></div>
          </section>
        </div>
      </template>
    </aside>
  </div>
</template>

<style scoped>
.pick-bar,.review-cart>div:last-child{display:flex;align-items:center;justify-content:space-between;gap:8px}.pick-bar{font-size:13px;padding:12px 20px;background:#f7f6f3}.pick-bar label{display:flex;gap:8px;align-items:center}
.drawer input[type=checkbox]{accent-color:#161616;cursor:pointer;flex:none;width:17px;height:17px;margin:0;align-self:center}
.review-cart{display:grid;gap:12px;font-size:14px}.review-lines{max-height:20vh;overflow:auto;font-size:12px;line-height:1.8}.review-cart button{flex:1}
.drawer-mask {
  position: fixed;
  inset: 0;
  background: rgba(20, 21, 23, 0.5);
  backdrop-filter: blur(4px);
  z-index: 95;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: min(432px, 100vw);
  height: 100%;
  background: #fff;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-lg);
}
.drawer-head {
  padding: 18px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.head-title { display: flex; align-items: center; gap: 8px; }
.head-count {
  font-size: 12px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-2);
}
.head-right { display: flex; align-items: center; gap: 10px; }
.clear-btn { border: none; background: transparent; font-size: 12px; font-weight: 600; color: var(--ink-3); cursor: pointer; }
.clear-btn:hover { color: var(--accent); }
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
.invalid-banner {
  padding: 10px 18px;
  background: var(--accent-soft);
  border-bottom: 1px solid #fecaca;
  color: var(--accent-hover);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
  font-weight: 600;
}
.inv-text { display: flex; align-items: center; gap: 6px; }
.inv-btn {
  border: 1px solid var(--accent);
  background: #fff;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
  cursor: pointer;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--ink-2);
  padding: 28px;
  text-align: center;
}
.empty-ico {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-3);
  display: grid;
  place-items: center;
  margin-bottom: 4px;
}
.empty-state h4 { font-size: 16px; color: var(--ink); }
.empty-state p { font-size: 13px; color: var(--ink-3); margin-bottom: 4px; }

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cart-row {
  display: flex;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}
.cart-row.invalid { opacity: 0.72; }
.thumb-link {
  position: relative;
  width: 82px;
  height: 82px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface-soft);
  flex-shrink: 0;
}
.thumb { width: 100%; height: 100%; object-fit: cover; }
.thumb-mask {
  position: absolute;
  inset: 0;
  background: rgba(20, 21, 23, 0.65);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  display: grid;
  place-items: center;
}
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.title {
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.spec-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 5px 0 8px; }
.spec { font-size: 11.5px; color: var(--ink-3); background: var(--surface-muted); padding: 1px 7px; border-radius: 5px; }
.warn-tag { font-size: 11px; font-weight: 700; color: var(--accent); background: var(--accent-soft); padding: 1px 6px; border-radius: 5px; }
.low-tag { font-size: 11px; font-weight: 700; color: var(--amber); background: var(--amber-soft); padding: 1px 6px; border-radius: 5px; }
.row-bottom { margin-top: auto; display: flex; align-items: center; gap: 8px; }
.price-box { display: flex; flex-direction: column; line-height: 1.2; }
.price { color: var(--accent); font-size: 15px; }
.sub-total { font-size: 11px; color: var(--ink-3); }
.stepper {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  overflow: hidden;
}
.stepper button {
  width: 26px;
  height: 26px;
  border: none;
  background: var(--surface-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.stepper button:disabled { opacity: 0.4; cursor: not-allowed; }
.stepper span { padding: 0 9px; font-size: 12.5px; font-weight: 700; }
.del-btn { border: none; background: transparent; color: var(--ink-3); padding: 4px; cursor: pointer; }
.del-btn:hover { color: var(--accent); }

.drawer-foot {
  padding: 14px 20px 22px;
  border-top: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.perk-line {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--emerald);
  font-weight: 600;
}
.sum-line {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 13px;
  color: var(--ink-2);
}
.sum-price { font-size: 22px; color: var(--accent); }
.full { width: 100%; padding: 12px; }
</style>

<style scoped>
@media(max-width:440px){.drawer-body{padding:12px}.cart-row{gap:8px}.thumb-link,.thumb{width:60px;height:68px}.row-bottom{flex-wrap:wrap;gap:5px}.info{min-width:0}}
</style>