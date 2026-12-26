<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../api/client'
import Icon from './Icon.vue'
import { notify, refreshCart, session } from '../stores/session'

const checkingOut = ref(false)
const busyItemId = ref<number | null>(null)

async function updateQty(cartId: number, qty: number) {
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
  checkingOut.value = true
  try {
    await api.clearCart()
    await refreshCart()
    session.cartOpen = false
    notify('订单已提交，感谢选购星选严选装备', 'success')
  } catch (e: any) {
    notify(e.message || '提交失败', 'error')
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
          <span class="head-count">{{ session.cart.totalCount }}</span>
        </div>
        <div class="head-right">
          <button
            v-if="session.cart.items.length > 0"
            class="clear-btn"
            :disabled="checkingOut"
            @click="clearAll"
          >
            清空
          </button>
          <button class="close-btn" aria-label="关闭购物袋" @click="session.cartOpen = false">
            <Icon name="close" :size="16" />
          </button>
        </div>
      </div>

      <div v-if="session.me.id <= 0" class="empty-state">
        <span class="empty-ico"><Icon name="bag" :size="28" /></span>
        <h4>登录后同步购物袋</h4>
        <p>跨设备保存心仪装备与已选尺码规格</p>
        <button class="btn btn-primary btn-sm" @click="session.cartOpen = false; session.authOpen = true">
          立即登录
        </button>
      </div>

      <div v-else-if="session.cart.items.length === 0" class="empty-state">
        <span class="empty-ico"><Icon name="bag" :size="28" /></span>
        <h4>购物袋空空如也</h4>
        <p>逛逛精选好物，找到适合下一段旅程的装备</p>
        <button class="btn btn-outline btn-sm" @click="session.cartOpen = false">继续浏览</button>
      </div>

      <div v-else class="drawer-body">
        <div v-for="item in session.cart.items" :key="item.id" class="cart-row">
          <router-link :to="`/product/${item.productId}`" class="thumb-link" @click="session.cartOpen = false">
            <img :src="item.coverImage" :alt="item.title" class="thumb" />
          </router-link>
          <div class="info">
            <router-link :to="`/product/${item.productId}`" class="title" @click="session.cartOpen = false">
              {{ item.title }}
            </router-link>
            <div class="spec">{{ item.specLabel || '标准规格' }}</div>
            <div class="row-bottom">
              <strong class="price">¥{{ item.price.toLocaleString('zh-CN') }}</strong>
              <div class="stepper">
                <button :disabled="busyItemId === item.id" aria-label="减少数量" @click="updateQty(item.id, item.quantity - 1)">
                  <Icon name="minus" :size="12" />
                </button>
                <span>{{ item.quantity }}</span>
                <button :disabled="busyItemId === item.id" aria-label="增加数量" @click="updateQty(item.id, item.quantity + 1)">
                  <Icon name="plus" :size="12" />
                </button>
              </div>
              <button class="del-btn" :disabled="busyItemId === item.id" aria-label="移除商品" @click="remove(item.id)">
                <Icon name="trash" :size="14" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="session.cart.items.length > 0" class="drawer-foot">
        <div class="sum-line">
          <span>预计总计 ({{ session.cart.totalCount }} 件 · 包邮)</span>
          <strong class="sum-price">¥{{ session.cart.totalPrice.toLocaleString('zh-CN', { minimumFractionDigits: 2 }) }}</strong>
        </div>
        <button class="btn btn-accent full" :disabled="checkingOut" @click="checkout">
          {{ checkingOut ? '提交中…' : '立即结算' }}
        </button>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.drawer-mask {
  position: fixed;
  inset: 0;
  background: rgba(17, 19, 21, 0.48);
  backdrop-filter: blur(4px);
  z-index: 95;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: min(420px, 100vw);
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
.head-title {
  display: flex;
  align-items: center;
  gap: 8px;
}
.head-count {
  font-size: 12px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-2);
}
.head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.clear-btn {
  border: none;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-3);
  cursor: pointer;
}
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
.thumb-link {
  width: 80px;
  height: 80px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface-soft);
  flex-shrink: 0;
}
.thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.info {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 14px;
  font-weight: 700;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.spec {
  font-size: 12px;
  color: var(--ink-3);
  margin: 4px 0 8px;
}
.row-bottom {
  display: flex;
  align-items: center;
  gap: 10px;
}
.price {
  color: var(--accent);
  font-size: 15px;
}
.stepper {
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
.stepper span {
  padding: 0 9px;
  font-size: 12.5px;
  font-weight: 700;
}
.del-btn {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--ink-3);
  padding: 4px;
  cursor: pointer;
}
.del-btn:hover { color: var(--accent); }
.drawer-foot {
  padding: 16px 20px 22px;
  border-top: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sum-line {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 13px;
  color: var(--ink-2);
}
.sum-price {
  font-size: 22px;
  color: var(--accent);
}
.full {
  width: 100%;
  padding: 12px;
}
</style>
