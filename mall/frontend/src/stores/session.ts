import { reactive } from 'vue'
import { api, safeUuid, type CartSummary, type UserMe } from '../api/client'

export interface ToastItem {
  id: number
  text: string
  type: 'info' | 'success' | 'error'
}

export const session = reactive({
  me: { id: 0, username: '', role: '', linked: false } as UserMe,
  loaded: false,
  authOpen: false,
  cartOpen: false,
  cart: { items: [], totalCount: 0, totalCents: 0, totalPrice: 0 } as CartSummary,
  toasts: [] as ToastItem[],
  lastBehaviorNote: ''
})

let toastSeq = 1

export function notify(text: string, type: 'info' | 'success' | 'error' = 'info') {
  const id = toastSeq++
  session.toasts.push({ id, text, type })
  setTimeout(() => {
    const idx = session.toasts.findIndex((t) => t.id === id)
    if (idx >= 0) session.toasts.splice(idx, 1)
  }, 3400)
}

export async function refreshMe() {
  try {
    session.me = await api.getMe()
  } catch {
    session.me = { id: 0, username: '', role: '', linked: false }
  } finally {
    session.loaded = true
  }
  if (session.me.id > 0) {
    await refreshCart()
  } else {
    session.cart = { items: [], totalCount: 0, totalCents: 0, totalPrice: 0 }
  }
}

export async function refreshCart() {
  try {
    session.cart = await api.getCart()
  } catch {
    // ignore cart fetch error when offline
  }
}

export function startPersonalizationLink() {
  if (session.me.id <= 0) {
    session.authOpen = true
    notify('请先登录商城账号后再关联个性化推荐', 'info')
    return
  }
  location.href = '/mall/api/link?back=' + encodeURIComponent(location.hash || '#/')
}

export async function unlinkPersonalization() {
  try {
    await api.unlink()
    await refreshMe()
    session.lastBehaviorNote = ''
    notify('已撤回个性化推荐授权，停止上报兴趣行为', 'success')
  } catch (e: any) {
    notify(e.message || '撤回失败', 'error')
  }
}

export async function reportBehaviorIfLinked(
  productId: number,
  category: string,
  type: 'VIEW' | 'FAVORITE' | 'ADD_CART'
) {
  if (!session.me.linked || session.me.id <= 0) return
  try {
    await api.sendBehavior({
      productId,
      category,
      type,
      eventId: safeUuid()
    })
    const label = type === 'VIEW' ? '浏览' : type === 'FAVORITE' ? '收藏' : '加购'
    session.lastBehaviorNote = `已同步「${label}」兴趣 (${category}) 到聚量智投`
  } catch {
    // 非阻塞：行为上报失败不影响顾客购物
  }
}
