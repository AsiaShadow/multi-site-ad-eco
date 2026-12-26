export interface UserMe {
  id: number
  username: string
  role: string
  linked: boolean
  remembered?: string
}

export interface Article {
  id: number
  channel: 'sports' | 'audio' | 'camera' | 'outdoor'
  title: string
  summary: string
  content?: string
  coverImage: string
  author: string
  sourceName: string
  tags: string
  tagList: string[]
  readMinutes: number
  viewCount: number
  likeCount: number
  featured: boolean
  publishedAt: string
  liked?: boolean
  bookmarked?: boolean
  comments?: Array<{
    id: number
    authorName: string
    content: string
    createdAt: string
  }>
  related?: Article[]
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

export const CHANNEL_LABELS: Record<string, string> = {
  all: '头条推荐',
  sports: '运动竞速',
  audio: '声学科技',
  camera: '影像视觉',
  outdoor: '山野户外'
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

export const newsApi = {
  getMe: () => req<UserMe>('/news/api/me'),
  login: (p: { username: string; password: string; remember: boolean; auto: boolean }) =>
    req<UserMe>('/news/api/login', { method: 'POST', body: JSON.stringify(p) }),
  register: (p: { username: string; password: string }) =>
    req<UserMe>('/news/api/register', { method: 'POST', body: JSON.stringify(p) }),
  logout: () => req<any>('/news/api/logout', { method: 'POST', body: '{}' }),
  resume: () => req<UserMe>('/news/api/resume', { method: 'POST', body: '{}' }),
  unlink: () => req<any>('/news/api/unlink', { method: 'POST', body: '{}' }),

  listArticles: (params: { channel?: string; q?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.channel && params.channel !== 'all') sp.set('channel', params.channel)
    if (params.q) sp.set('q', params.q)
    const qs = sp.toString()
    return req<{ items: Article[]; featured: Article[]; hot: Article[]; total: number }>(
      `/news/api/local/articles${qs ? '?' + qs : ''}`
    )
  },
  getArticle: (id: number) => req<Article>(`/news/api/local/articles/${id}`),
  toggleLike: (id: number) =>
    req<{ liked: boolean; likeCount: number }>(`/news/api/local/articles/${id}/like`, { method: 'POST', body: '{}' }),
  toggleBookmark: (id: number) =>
    req<{ bookmarked: boolean }>(`/news/api/local/articles/${id}/bookmark`, { method: 'POST', body: '{}' }),
  addComment: (id: number, content: string, authorName: string) =>
    req<any>(`/news/api/local/articles/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content, authorName })
    }),
  listBookmarks: () => req<{ items: Article[]; total: number }>('/news/api/local/bookmarks')
}

export async function requestEcoAdWithTimeout(slot: 'NEWS_FEED' | 'NEWS_BOTTOM', timeoutMs = 800): Promise<EcoAd | null> {
  const eco = (window as any).Eco
  if (!eco || typeof eco.request !== 'function') return null
  try {
    const ad = await Promise.race([
      eco.request(slot),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
    ])
    return ad || null
  } catch {
    return null
  }
}
