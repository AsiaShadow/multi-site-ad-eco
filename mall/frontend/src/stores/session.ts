import { reactive } from 'vue'
import { api, safeUuid, type CartSummary, type HistoryItem, type UserMe } from '../api/client'
import { syncCompareAccount } from './compare'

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
  recentHistory: [] as HistoryItem[],
  historyPaused: false,
  historyPersonalized: true,
  toasts: [] as ToastItem[]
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

export function openPrivacyPanel() {
  window.dispatchEvent(new Event('open-privacy'))
}

export async function refreshMe() {
  const prevId = session.me.id
  try {
    session.me = await api.getMe()
  } catch {
    session.me = { id: 0, username: '', role: '', linked: false }
  } finally {
    session.loaded = true
  }
  syncCompareAccount(session.me.id)
  if (session.me.id > 0) {
    await Promise.all([refreshCart(), refreshHistorySummary()])
  } else {
    if (prevId > 0) {
      session.cart = { items: [], totalCount: 0, totalCents: 0, totalPrice: 0 }
    }
    session.recentHistory = []
    session.historyPaused = false
    session.historyPersonalized = true
  }
}

export async function refreshCart() {
  try {
    session.cart = await api.getCart()
  } catch {
    // ignore cart fetch error when offline
  }
}

export async function refreshHistorySummary() {
  if (session.me.id <= 0) {
    session.recentHistory = []
    return
  }
  try {
    const res = await api.getHistory()
    session.recentHistory = Array.isArray(res.items) ? res.items : []
    session.historyPaused = Boolean(res.paused)
    session.historyPersonalized = res.personalized !== false
  } catch {
    session.recentHistory = []
  }
}

export async function recordProductHistoryVisit(productId: number) {
  if (session.me.id <= 0 || session.historyPaused) return
  try {
    await api.postHistory({ action: 'visit', id: productId, position: 0 })
    refreshHistorySummary().catch(() => {})
  } catch {
    // 非阻塞
  }
}

export async function reportBehaviorIfAllowed(
  productId: number,
  category: string,
  type: 'VIEW' | 'FAVORITE' | 'ADD_CART'
) {
  if (session.me.id <= 0 || !session.me.linked) return
  try {
    await api.sendBehavior({
      productId,
      category,
      type,
      eventId: safeUuid()
    })
  } catch {
    // 非阻塞：行为上报失败或未授权不影响顾客购物
  }
}
