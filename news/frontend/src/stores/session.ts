import { reactive } from 'vue'
import { newsApi, type UserMe } from '../api/client'

export const newsSession = reactive({
  me: { id: 0, username: '', role: '', linked: false } as UserMe,
  loaded: false,
  authOpen: false,
  toasts: [] as Array<{ id: number; text: string; type: 'info' | 'success' | 'error' }>
})

let seq = 1
export function notify(text: string, type: 'info' | 'success' | 'error' = 'info') {
  const id = seq++
  newsSession.toasts.push({ id, text, type })
  setTimeout(() => {
    const idx = newsSession.toasts.findIndex((t) => t.id === id)
    if (idx >= 0) newsSession.toasts.splice(idx, 1)
  }, 3200)
}

export async function refreshMe() {
  try {
    newsSession.me = await newsApi.getMe()
  } catch {
    newsSession.me = { id: 0, username: '', role: '', linked: false }
  } finally {
    newsSession.loaded = true
  }
}

export function startLink() {
  if (newsSession.me.id <= 0) {
    newsSession.authOpen = true
    notify('请先登录潮汐资讯后再关联个性化推荐', 'info')
    return
  }
  location.href = '/news/api/link?back=' + encodeURIComponent(location.hash || '#/')
}

export async function unlink() {
  try {
    await newsApi.unlink()
    await refreshMe()
    notify('已撤回个性化推荐授权', 'success')
  } catch (e: any) {
    notify(e.message || '撤回失败', 'error')
  }
}
