import { reactive } from 'vue'
import { api, type Product } from '../api/client'
import { notify } from './session'

export interface CompareSeed {
  id: number
  title: string
  coverImage: string
  price?: number | null
  category?: string
}

const STORAGE_PREFIX = 'starmall:compare:v2:'

function storageKey(uid: number): string {
  return `${STORAGE_PREFIX}${uid > 0 ? `u_${uid}` : 'guest'}`
}

function readStored(uid: number): CompareSeed[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey(uid))
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((x) => x && typeof x.id === 'number' && x.id > 0)
      .slice(0, 4)
      .map((x) => ({
        id: Number(x.id),
        title: String(x.title || `商品 #${x.id}`),
        coverImage: String(x.coverImage || '/mall/images/prod-1-shoe.jpg'),
        price: typeof x.price === 'number' ? x.price : null,
        category: typeof x.category === 'string' ? x.category : ''
      }))
  } catch {
    return []
  }
}

function writeStored(uid: number, items: CompareSeed[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(items.slice(0, 4)))
  } catch {
    // ignore storage quota errors
  }
}

export const compareStore = reactive({
  accountId: -1,
  seeds: [] as CompareSeed[],
  panelOpen: false,
  loading: false,
  onlyDiff: false,
  products: [] as Product[]
})

export function syncCompareAccount(uid: number) {
  const normalized = uid > 0 ? uid : 0
  if (compareStore.accountId === normalized) return
  compareStore.accountId = normalized
  compareStore.seeds = readStored(normalized)
  compareStore.products = []
  compareStore.panelOpen = false
}

export function isInCompare(productId: number): boolean {
  return compareStore.seeds.some((s) => s.id === productId)
}

export function addCompareItem(item: CompareSeed): boolean {
  if (compareStore.accountId < 0) syncCompareAccount(0)
  if (isInCompare(item.id)) return true
  if (compareStore.seeds.length >= 4) {
    notify('最多同时对比 4 件商品，请先移出 1 件后再添加', 'info')
    return false
  }
  compareStore.seeds.push({
    id: item.id,
    title: item.title,
    coverImage: item.coverImage || '/mall/images/prod-1-shoe.jpg',
    price: item.price ?? null,
    category: item.category || ''
  })
  writeStored(compareStore.accountId, compareStore.seeds)
  notify(`已加入对比（${compareStore.seeds.length}/4）：${item.title}`, 'success')
  return true
}

export function removeCompareItem(productId: number) {
  if (compareStore.accountId < 0) syncCompareAccount(0)
  compareStore.seeds = compareStore.seeds.filter((s) => s.id !== productId)
  compareStore.products = compareStore.products.filter((p) => p.id !== productId)
  writeStored(compareStore.accountId, compareStore.seeds)
  if (compareStore.seeds.length < 2 && compareStore.panelOpen) {
    // 保留弹层让用户明确看到缺项提示，或允许继续浏览添加
  }
}

export function toggleCompareItem(item: CompareSeed) {
  if (isInCompare(item.id)) {
    removeCompareItem(item.id)
    notify(`已移出对比：${item.title}`, 'info')
  } else {
    addCompareItem(item)
  }
}

export function clearCompare() {
  if (compareStore.accountId < 0) syncCompareAccount(0)
  compareStore.seeds = []
  compareStore.products = []
  compareStore.panelOpen = false
  writeStored(compareStore.accountId, [])
  notify('已清空商品对比栏', 'info')
}

export async function refreshCompareProducts() {
  const ids = compareStore.seeds.map((s) => s.id)
  if (ids.length === 0) {
    compareStore.products = []
    return
  }
  compareStore.loading = true
  try {
    const fetched = await api.compareProducts(ids)
    compareStore.products = fetched
    // 同步更新 seed 信息（价格/封面可能变动）
    const byId = new Map(fetched.map((p) => [p.id, p]))
    compareStore.seeds = compareStore.seeds.map((s) => {
      const latest = byId.get(s.id)
      return latest
        ? {
            id: latest.id,
            title: latest.title,
            coverImage: latest.coverImage,
            price: latest.price,
            category: latest.category
          }
        : s
    })
    writeStored(compareStore.accountId, compareStore.seeds)
  } finally {
    compareStore.loading = false
  }
}

export async function openComparePanel() {
  if (compareStore.seeds.length < 2) {
    notify('请至少选择 2 件商品后再开始对比', 'info')
    return
  }
  compareStore.panelOpen = true
  await refreshCompareProducts()
}

export function closeComparePanel() {
  compareStore.panelOpen = false
}

// 初始加载游客态对比数据，待 /api/me 返回后由 refreshMe 切换到账号隔离键
syncCompareAccount(0)
