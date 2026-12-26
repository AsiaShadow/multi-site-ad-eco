import { reactive } from 'vue'
import { reelsApi, type UserMe } from '../api/client'

export const reelsSession = reactive({
  me: { id: 0, username: '', role: '', linked: false } as UserMe,
  loaded: false,
  authOpen: false,
  toasts: [] as Array<{ id: number; text: string; type: 'info' | 'success' | 'error' }>
})

let seq = 1
export function notify(text: string, type: 'info' | 'success' | 'error' = 'info') {
  const id = seq++
  reelsSession.toasts.push({ id, text, type })
  setTimeout(() => {
    const idx = reelsSession.toasts.findIndex((t) => t.id === id)
    if (idx >= 0) reelsSession.toasts.splice(idx, 1)
  }, 3000)
}

export async function refreshMe() {
  try {
    reelsSession.me = await reelsApi.getMe()
  } catch {
    reelsSession.me = { id: 0, username: '', role: '', linked: false }
  } finally {
    reelsSession.loaded = true
  }
}

export function startLink() {
  if (reelsSession.me.id <= 0) {
    reelsSession.authOpen = true
    notify('请先登录光年视界后再关联个性化推荐', 'info')
    return
  }
  location.href = '/reels/api/link?back=' + encodeURIComponent(location.hash || '#/')
}

export async function unlink() {
  try {
    await reelsApi.unlink()
    await refreshMe()
    notify('已撤回个性化推荐授权', 'success')
  } catch (e: any) {
    notify(e.message || '撤回失败', 'error')
  }
}
