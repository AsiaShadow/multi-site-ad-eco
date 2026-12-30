import { reactive } from 'vue'
import { reelsApi, type HistoryItem, type UserMe, type ShortVideo } from '../api/client'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ReelsToast {
  id: number
  text: string
  type: 'info' | 'success' | 'error'
  action?: ToastAction
}

export const reelsSession = reactive({
  me: { id: 0, username: '', role: '', linked: false } as UserMe,
  loaded: false,
  authOpen: false,
  recentHistory: [] as HistoryItem[],
  historyPaused: false,
  historyPersonalized: true,
  historyEpoch: 0,
  deletedHistoryIds: new Set<number>(),
  toasts: [] as ReelsToast[]
})

let seq = 1
export function notify(
  text: string,
  type: 'info' | 'success' | 'error' = 'info',
  action?: ToastAction
) {
  const id = seq++
  reelsSession.toasts.push({ id, text, type, action })
  setTimeout(() => {
    const idx = reelsSession.toasts.findIndex((t) => t.id === id)
    if (idx >= 0) reelsSession.toasts.splice(idx, 1)
  }, action ? 4800 : 3200)
}

export function openPrivacyPanel() {
  window.dispatchEvent(new Event('open-privacy'))
}

export async function refreshMe() {
  const previous = reelsSession.me.id
  try {
    reelsSession.me = await reelsApi.getMe()
  } catch {
    reelsSession.me = { id: 0, username: '', role: '', linked: false }
  } finally {
    if(previous!==reelsSession.me.id){
      reelsSession.historyEpoch++
      reelsSession.recentHistory=[]
    }
    reelsSession.loaded = true
  }
  reelsSession.deletedHistoryIds.clear()
  if (reelsSession.me.id > 0) {
    await refreshHistorySummary()
  } else {
    reelsSession.recentHistory = []
    reelsSession.historyPaused = false
    reelsSession.historyPersonalized = true
  }
}

export async function refreshHistorySummary() {
  const epoch=reelsSession.historyEpoch
  if (reelsSession.me.id <= 0) {
    reelsSession.recentHistory = []
    return
  }
  try {
    const res = await reelsApi.getHistory()
    if(epoch!==reelsSession.historyEpoch)return
    reelsSession.recentHistory = Array.isArray(res.items) ? res.items : []
    reelsSession.historyPaused = Boolean(res.paused)
    reelsSession.historyPersonalized = res.personalized !== false
  } catch {
    reelsSession.recentHistory = []
  }
}

export function markHistoryDeleted(videoId?: number) {
  reelsSession.historyEpoch += 1
  if (videoId && videoId > 0) {
    reelsSession.deletedHistoryIds.add(videoId)
  }
}

export async function reportVideoProgressSafely(
  video: ShortVideo,
  positionSec: number,
  sessionEpoch: number,
  watchedSec: number
) {
  const videoId=video.id
  if (reelsSession.me.id <= 0 || reelsSession.historyPaused) return
  if (sessionEpoch !== reelsSession.historyEpoch) return
  if (reelsSession.deletedHistoryIds.has(videoId)) return
  try {
    const {saved}=await reelsApi.saveProgress(videoId, Math.max(0, Math.floor(positionSec)), Math.round(watchedSec))
    if(!saved || sessionEpoch!==reelsSession.historyEpoch || reelsSession.historyPaused)return
    const item={id:video.id,title:video.title,image:video.posterUrl,category:video.category,
      position:positionSec,visitedAt:new Date().toISOString(),available:true}
    reelsSession.recentHistory=[item,...reelsSession.recentHistory.filter(h=>h.id!==videoId)].slice(0,100)
  } catch {
    // 非阻塞
  }
}
