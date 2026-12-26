export interface UserMe {
  id: number
  username: string
  role: string
  linked: boolean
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
  bookmarked: boolean
  lastPositionSec: number
  commentCount: number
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

export const CAT_LABELS: Record<string, string> = {
  all: '推荐',
  sports: '运动',
  audio: '声学',
  camera: '影像',
  outdoor: '山野'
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
  if (!res.ok) throw new Error(data?.error || `请求失败 (${res.status})`)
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
  unlink: () => req<any>('/reels/api/unlink', { method: 'POST', body: '{}' }),

  listVideos: (category = 'all') => {
    const qs = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : ''
    return req<{ items: ShortVideo[]; total: number }>(`/reels/api/local/videos${qs}`)
  },
  recordView: (id: number) => req<any>(`/reels/api/local/videos/${id}/view`, { method: 'POST', body: '{}' }),
  saveProgress: (id: number, positionSec: number) =>
    req<any>(`/reels/api/local/videos/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify({ positionSec })
    }),
  toggleLike: (id: number) =>
    req<{ liked: boolean; likeCount: number }>(`/reels/api/local/videos/${id}/like`, { method: 'POST', body: '{}' }),
  toggleBookmark: (id: number) =>
    req<{ bookmarked: boolean; bookmarkCount: number }>(`/reels/api/local/videos/${id}/bookmark`, {
      method: 'POST',
      body: '{}'
    }),
  listComments: (id: number) => req<{ items: any[] }>(`/reels/api/local/videos/${id}/comments`),
  addComment: (id: number, content: string, authorName: string) =>
    req<any>(`/reels/api/local/videos/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content, authorName })
    })
}

export async function requestReelsAd(timeoutMs = 800): Promise<EcoAd | null> {
  const eco = (window as any).Eco
  if (!eco || typeof eco.request !== 'function') return null
  try {
    const ad = await Promise.race([
      eco.request('REELS_CARD'),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
    ])
    return ad || null
  } catch {
    return null
  }
}
