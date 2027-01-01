export interface UserMe {
  id: number
  username: string
  role: string
  linked?: boolean
  remembered?: string
}

export interface Product {
  id: number
  merchantId: number
  title: string
  subtitle: string
  category: 'sports' | 'audio' | 'camera' | 'outdoor'
  tags: string
  tagList: string[]
  priceCents: number
  price: number
  originalPriceCents: number
  originalPrice: number
  stock: number
  salesCount: number
  rating: number
  status: 'ON_SALE' | 'OFF_SHELF'
  offShelfReason: string
  coverImage: string
  galleryJson: string
  specsJson: string
  description: string
  landingUrl: string
  favorited?: boolean
  similarProducts?: Product[]
  adLink?: Record<string, any> | null
}

export interface PlatformCampaign {
  id: number
  productId: number
  title: string
  image: string
  reelsImage?: string
  category: string
  mode: 'CPC' | 'VCPM'
  price: number
  budget: number
  daily: number
  requestId: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED'
  reason: string
}

export interface CartSummary {
  receipts?: Array<{receipt:string;created:string;cents:number;products:number;shared:boolean;lines?:Array<{product:number;title:string;spec:string;price:number;quantity:number}>}>
  items: Array<{
    id: number
    productId: number
    specLabel: string
    quantity: number
    title: string
    subtitle: string
    category: string
    priceCents: number
    price: number
    subtotalCents: number
    coverImage: string
    status: string
    stock: number
  }>
  totalCount: number
  totalCents: number
  totalPrice: number
}

export interface HistoryItem {
  id: number
  title: string
  image: string
  category: string
  position: number
  visitedAt: string
  available: boolean
  price?: number | null
  lastPrice?: number | null
  visits?: number | null
}

export interface HistoryResponse {
  items: HistoryItem[]
  paused: boolean
  personalized: boolean
}

export type HistoryActionPayload =
  | { action: 'visit'; id: number; position: number }
  | { action: 'delete'; id: number }
  | { action: 'clear' }
  | { action: 'deleteMany'; ids: number[] }
  | { action: 'pause'; value: boolean }
  | { action: 'personalize'; value: boolean }

export const CATEGORY_LABELS: Record<string, string> = {
  all: '全部严选',
  sports: '运动竞速',
  audio: '声学音频',
  camera: '影像摄影',
  outdoor: '山野露营'
}

export function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'evt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    },
    ...init
  })
  const text = await res.text()
  let data: any = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    throw new Error(data?.error || `请求失败 (${res.status})`)
  }
  return data as T
}

export const api = {
  // 认证与会话接口
  getMe: () => request<UserMe>('/mall/api/me'),
  login: (payload: { username: string; password: string; remember: boolean; auto: boolean }) =>
    request<UserMe>('/mall/api/login', { method: 'POST', body: JSON.stringify(payload) }),
  register: (payload: { username: string; password: string }) =>
    request<UserMe>('/mall/api/register', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<Record<string, any>>('/mall/api/logout', { method: 'POST', body: '{}' }),
  resume: () => request<UserMe>('/mall/api/resume', { method: 'POST', body: '{}' }),

  // 商城行为事件上报（由后端按最新隐私与授权状态处理）
  sendBehavior: (payload: { productId: number; category: string; type: 'VIEW' | 'FAVORITE' | 'ADD_CART'; eventId: string }) =>
    request<Record<string, any>>('/mall/api/behaviors', { method: 'POST', body: JSON.stringify(payload) }),

  // 商家广告联动接口
  listCampaigns: () => request<PlatformCampaign[]>('/mall/api/campaigns'),
  createCampaign: (payload: {
    productId: number
    title: string
    image: string
    reelsImage?: string
    category: string
    mode: 'CPC' | 'VCPM'
    price: number
    budget: number
    daily: number
    requestId: string
  }) => request<PlatformCampaign>('/mall/api/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  notifyOffline: (productId: number) =>
    request<Record<string, any>>('/mall/api/offline', { method: 'POST', body: JSON.stringify({ productId }) }),

  // 商城本地业务接口 (/mall/api/local/*)
  listProducts: async (params: Record<string, string | number | boolean | undefined> = {}) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== null) sp.set(k, String(v))
    })
    const q = sp.toString()
    const res = await request<{ ok: boolean; data: { items: Product[]; total: number } }>(
      `/mall/api/local/products${q ? '?' + q : ''}`
    )
    return res.data
  },
  getProduct: async (id: number) => {
    const res = await request<{ ok: boolean; data: Product }>(`/mall/api/local/products/${id}`)
    return res.data
  },
  compareProducts: async (ids: number[]) => {
    const unique = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0))).slice(0, 4)
    if (unique.length === 0) return [] as Product[]
    try {
      const res = await request<{ ok: boolean; data: { items: Product[]; total: number } }>(
        `/mall/api/local/products/compare?ids=${unique.join(',')}`
      )
      return Array.isArray(res.data?.items) ? res.data.items : []
    } catch {
      const fetched = await Promise.all(unique.map((id) => api.getProduct(id).catch(() => null)))
      return fetched.filter((x): x is Product => x !== null)
    }
  },
  createProduct: async (payload: Record<string, any>) => {
    const res = await request<{ ok: boolean; data: Product }>('/mall/api/local/products', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
    return res.data
  },
  updateProduct: async (id: number, payload: Record<string, any>) => {
    const res = await request<{ ok: boolean; data: Product }>(`/mall/api/local/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    })
    return res.data
  },
  toggleProductStatus: async (id: number, status: 'ON_SALE' | 'OFF_SHELF', offShelfReason = '') => {
    const res = await request<{ ok: boolean; data: Product }>(`/mall/api/local/products/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, offShelfReason })
    })
    return res.data
  },
  listFavorites: async () => {
    const res = await request<{ ok: boolean; data: { items: Product[]; total: number } }>('/mall/api/local/favorites')
    return res.data.items
  },
  toggleFavorite: async (productId: number) => {
    const res = await request<{ ok: boolean; data: { productId: number; favorited: boolean } }>(
      `/mall/api/local/favorites/${productId}`,
      { method: 'POST', body: '{}' }
    )
    return res.data
  },
  getCart: async () => {
    const res = await request<{ ok: boolean; data: CartSummary }>('/mall/api/local/cart')
    return res.data
  },
  addToCart: async (productId: number, specLabel: string, quantity = 1) => {
    const res = await request<{ ok: boolean; data: CartSummary }>('/mall/api/local/cart', {
      method: 'POST',
      body: JSON.stringify({ productId, specLabel, quantity })
    })
    return res.data
  },
  updateCartItem: async (cartId: number, quantity: number) => {
    const res = await request<{ ok: boolean; data: CartSummary }>(`/mall/api/local/cart/${cartId}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity })
    })
    return res.data
  },
  removeCartItem: async (cartId: number) => {
    const res = await request<{ ok: boolean; data: CartSummary }>(`/mall/api/local/cart/${cartId}`, {
      method: 'DELETE'
    })
    return res.data
  },
  simulateCart: async (items:CartSummary['items'],measure=false) => {
    const res=await request<{ok:boolean;data:CartSummary}>('/mall/api/local/cart/simulate',{
      method:'POST',body:JSON.stringify({measure,items:items.map(({id,quantity,priceCents})=>({id,quantity,priceCents}))})
    })
    return res.data
  },
  clearCart: async () => {
    const res = await request<{ ok: boolean; data: CartSummary }>('/mall/api/local/cart/clear', {
      method: 'DELETE'
    })
    return res.data
  },
  recordVisit: (payload: { productId: number; sourceSite: string; clickRef: string }) =>
    request<Record<string, any>>('/mall/api/local/visits', { method: 'POST', body: JSON.stringify(payload) }),
  listVisits: async () => {
    const res = await request<{ ok: boolean; data: { items: any[] } }>('/mall/api/local/visits')
    return res.data.items
  },

  // V2.0 足迹与偏好接口
  getHistory: () => request<HistoryResponse>('/mall/api/local/history'),
  postHistory: (payload: HistoryActionPayload) =>
    request<{ ok: boolean }>('/mall/api/local/history', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
}
