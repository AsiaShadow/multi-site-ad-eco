import { reactive } from 'vue'

export interface VideoMoment {
  id: string
  sec: number
  note: string
  createdAt: string
  createdTs?: number
}

type AccountBucket = Record<string, VideoMoment[]>
type MomentsStoreShape = Record<string, AccountBucket>

const STORAGE_KEY = 'reels_video_moments_v1'
const MAX_MOMENTS_PER_VIDEO = 50
const MAX_VIDEOS_PER_ACCOUNT = 80

function accountKeyFor(userId: number): string {
  return userId > 0 ? `u_${userId}` : 'guest'
}

function readAll(): MomentsStoreShape {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(data: MomentsStoreShape): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

function readBucket(accountKey: string, videoId: number): VideoMoment[] {
  if (videoId <= 0) return []
  const all = readAll()
  const list = all[accountKey]?.[String(videoId)]
  if (!Array.isArray(list)) return []
  return list
    .filter(
      (item): item is VideoMoment =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.sec === 'number' &&
        Number.isFinite(item.sec) &&
        item.sec >= 0
    )
    .sort((a, b) => a.sec - b.sec || a.id.localeCompare(b.id))
}

function writeBucket(accountKey: string, videoId: number, items: VideoMoment[]): boolean {
  if (videoId <= 0) return false
  const all = readAll()
  const bucket: AccountBucket = { ...(all[accountKey] || {}) }
  const key = String(videoId)
  if (items.length === 0) {
    delete bucket[key]
  } else {
    bucket[key] = items.slice(0, MAX_MOMENTS_PER_VIDEO)
    const keys = Object.keys(bucket)
    if (keys.length > MAX_VIDEOS_PER_ACCOUNT) {
      momentsState.error = '已标记 80 个视频，请先清理不再需要的书签。'
      return false
    }
  }
  all[accountKey] = bucket
  momentsState.error = writeAll(all) ? '' : '本机存储不可用，未保存更改。请检查浏览器存储空间。'
  return !momentsState.error
}

export const momentsState = reactive<{
  error: string
  accountKey: string
  videoId: number
  items: VideoMoment[]
}>({
  error: '',
  accountKey: 'guest',
  videoId: 0,
  items: []
})

export function syncMomentsContext(userId: number, videoId: number): void {
  const nextAccount = accountKeyFor(userId)
  const nextVideo = Math.max(0, Math.floor(videoId || 0))
  momentsState.error = ''
  momentsState.accountKey = nextAccount
  momentsState.videoId = nextVideo
  momentsState.items = readBucket(nextAccount, nextVideo)
}

export function addVideoMoment(sec: number, note: string): VideoMoment | null {
  if (momentsState.videoId <= 0) return null
  if (momentsState.items.length >= MAX_MOMENTS_PER_VIDEO) {
    momentsState.error = '本视频已有 50 条书签，请先移除部分书签。'
    return null
  }
  const cleanSec = Math.max(0, Math.floor(sec || 0))
  const cleanNote = note.trim().slice(0, 80)
  const now = new Date()
  const nowTs = now.getTime()
  const createdAt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const item: VideoMoment = {
    id: `${nowTs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sec: cleanSec,
    note: cleanNote,
    createdAt,
    createdTs: nowTs
  }
  const next = [...momentsState.items, item]
    .sort((a, b) => a.sec - b.sec || a.id.localeCompare(b.id))
    .slice(0, MAX_MOMENTS_PER_VIDEO)
  if (!writeBucket(momentsState.accountKey, momentsState.videoId, next)) return null
  momentsState.items = next
  return item
}

export function updateVideoMomentNote(id: string, note: string): VideoMoment | null {
  if (momentsState.videoId <= 0) return null
  const idx = momentsState.items.findIndex((item) => item.id === id)
  if (idx < 0) return null
  const cleanNote = note.trim().slice(0, 80)
  const updated: VideoMoment = {
    ...momentsState.items[idx],
    note: cleanNote
  }
  const next = [
    ...momentsState.items.slice(0, idx),
    updated,
    ...momentsState.items.slice(idx + 1)
  ]
  if (!writeBucket(momentsState.accountKey, momentsState.videoId, next)) return null
  momentsState.items = next
  return updated
}

export function removeVideoMoment(id: string): void {
  const next = momentsState.items.filter((item) => item.id !== id)
  if (next.length === momentsState.items.length) return
  if (writeBucket(momentsState.accountKey, momentsState.videoId, next)) momentsState.items = next
}

export function clearVideoMoments(): void {
  if (momentsState.items.length === 0) return
  if (writeBucket(momentsState.accountKey, momentsState.videoId, [])) momentsState.items = []
}
