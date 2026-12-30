export interface UserMe {
  id: number
  username: string
  role: string
  linked?: boolean
  remembered?: string
}

export interface ShortVideo {
  id: number
  category: 'sports' | 'audio' | 'camera' | 'outdoor'
  title: string
  description: string
  creatorName: string
  creatorHandle: string
  creatorAvatar: string
  videoUrl: string
  posterUrl: string
  durationSec: number
  tags: string
  tagList: string[]
  musicTitle: string
  viewCount: number
  likeCount: number
  bookmarkCount: number
  shareCount: number
  liked: boolean
  later: boolean
  bookmarked: boolean
  lastPositionSec: number
  commentCount: number
  reason?: string
  subscribed?: boolean
  createdAt?: string
}

export type StudioStatus = 'PENDING' | 'PUBLIC' | 'REJECTED' | 'OFFLINE' | 'WITHDRAWN'

export interface StudioVideo extends ShortVideo {
  status: StudioStatus
  version: number
  reviewNote: string
  createdAt: string
}

export interface EcoAd {
  title: string
  image: string
  url: string
  token: string
  category: string
  brand: string
  matched?: boolean
  reason?: string
}

export interface HistoryItem {
  id: number
  title: string
  image: string
  category: string
  position: number
  visitedAt: string
  available: boolean
}

export interface HistoryResponse {
  items: HistoryItem[]
  paused: boolean
  personalized: boolean
}

export type HistoryActionPayload =
  | { action: 'delete'; id: number }
  | { action: 'clear' }
  | { action: 'pause'; value: boolean }
  | { action: 'personalize'; value: boolean }

export const CAT_LABELS: Record<string, string> = {
  all: '推荐',
  sports: '运动',
  audio: '声学',
  camera: '影像',
  outdoor: '山野'
}

export const STUDIO_STATUS_LABELS: Record<StudioStatus, string> = {
  PENDING: '审核中',
  PUBLIC: '已公开',
  REJECTED: '已驳回',
  OFFLINE: '已下架',
  WITHDRAWN: '已撤回'
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init
  })
  const text = await res.text()
  let data: any = {}
  if (text) {
    try { data = JSON.parse(text) } catch { data = { error: text } }
  }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败 (${res.status})`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return data as T
}

export const reelsApi = {
  getMe: () => req<UserMe>('/reels/api/me'),
  login: (p: { username: string; password: string; remember: boolean; auto: boolean }) =>
    req<UserMe>('/reels/api/login', { method: 'POST', body: JSON.stringify(p) }),
  register: (p: { username: string; password: string }) =>
    req<UserMe>('/reels/api/register', { method: 'POST', body: JSON.stringify(p) }),
  logout: () => req<any>('/reels/api/logout', { method: 'POST', body: '{}' }),
  resume: () => req<UserMe>('/reels/api/resume', { method: 'POST', body: '{}' }),

  listVideos: (params: { category?: string; q?: string; related?: number; list?: string; id?: number } = {}) => {
    const sp = new URLSearchParams()
    if (params.category && params.category !== 'all') sp.set('category', params.category)
    if (params.q && params.q.trim()) sp.set('q', params.q.trim())
    if (params.list) sp.set('list', params.list)
    if (params.id) sp.set('id', String(params.id))
    if (params.related && params.related > 0) sp.set('related', String(params.related))
    const qs = sp.toString()
    return req<{ items: ShortVideo[]; total: number }>(`/reels/api/local/videos${qs ? '?' + qs : ''}`)
  },
  setLater: (id: number, enabled: boolean) =>
    req<{later:boolean}>(`/reels/api/local/videos/${id}/later`, {method:'POST', body:JSON.stringify({enabled})}),
  report: (id: number, reason: string) =>
    req<{ok:boolean}>('/reels/api/local/studio/report', {method:'POST', body:JSON.stringify({id,reason})}),
  recordView: (id: number) => req<any>(`/reels/api/local/videos/${id}/view`, { method: 'POST', body: '{}' }),
  saveProgress: (id: number, positionSec: number, watchedSec: number) =>
    req<any>(`/reels/api/local/videos/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify({ positionSec, watchedSec })
    }),
  toggleLike: (id: number) =>
    req<{ liked: boolean; likeCount: number }>(`/reels/api/local/videos/${id}/like`, { method: 'POST', body: '{}' }),
  toggleBookmark: (id: number) =>
    req<{ bookmarked: boolean; bookmarkCount: number }>(`/reels/api/local/videos/${id}/bookmark`, { method: 'POST', body: '{}' }),
  updates: (ids?:number[]) => req<{unread:number[]}>('/reels/api/local/videos/updates',
    ids ? {method:'POST',body:JSON.stringify({ids})}:undefined),
  toggleSubscribe: (id: number) =>
    req<{ subscribed: boolean }>(`/reels/api/local/videos/${id}/subscribe`, { method: 'POST', body: '{}' }).then(result=>{window.dispatchEvent(new Event('reels:updates'));return result}),
  toggleHide: (id: number) =>
    req<{ hidden: boolean }>(`/reels/api/local/videos/${id}/hide`, { method: 'POST', body: '{}' }).then(result=>{window.dispatchEvent(new Event('reels:updates'));return result}),
  listComments: (id: number) => req<{ items: any[] }>(`/reels/api/local/videos/${id}/comments`),
  addComment: (id: number, content: string, authorName: string) =>
    req<any>(`/reels/api/local/videos/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content, authorName })
    }),

  // V2.0 观看历史与偏好接口
  getHistory: () => req<HistoryResponse>('/reels/api/local/history'),
  postHistory: (payload: HistoryActionPayload) =>
    req<{ ok: boolean }>('/reels/api/local/history', { method: 'POST', body: JSON.stringify(payload) }),

  // V2.0 创作投稿与管理员审核接口
  listStudio: (scope: 'mine' | 'review') =>
    req<{ items: StudioVideo[] }>(`/reels/api/local/studio?scope=${scope}`),
  studioDecision: (payload: {
    id: number
    version: number
    action: 'approve' | 'reject' | 'offline' | 'withdraw'
    reason: string
  }) => req<{ ok: boolean }>('/reels/api/local/studio/decision', { method: 'POST', body: JSON.stringify(payload) }),

  uploadStudioVideo: (
    formData: FormData,
    onProgress?: (pct: number) => void,
    onCancelRef?: (abort: () => void) => void
  ): Promise<any> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/reels/api/local/studio', true)
      xhr.withCredentials = true
      if (onCancelRef) onCancelRef(() => xhr.abort())
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100))
        }
      }
      xhr.onload = () => {
        let data: any = {}
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : {}
        } catch {
          data = { error: xhr.responseText }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data)
        } else {
          const err = new Error(data?.error || `上传失败 (${xhr.status})`) as Error & { status?: number }
          err.status = xhr.status
          reject(err)
        }
      }
      xhr.onerror = () => reject(new Error('网络异常，上传中断'))
      xhr.onabort = () => reject(new Error('已取消上传'))
      xhr.send(formData)
    })
}

export async function requestReelsAd(timeoutMs = 800, category = ''): Promise<EcoAd | null> {
  const eco = (window as any).Eco
  if (!eco || typeof eco.request !== 'function') return null
  try {
    const ad = await Promise.race([
      eco.request('REELS_CARD', category),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
    ])
    return ad || null
  } catch {
    return null
  }
}
