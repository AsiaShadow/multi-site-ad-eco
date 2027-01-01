import { reactive } from 'vue'
import type { ShortVideo } from '../api/client'

export interface QueueVideoItem {
  id: number
  title: string
  posterUrl: string
  creatorName: string
  creatorHandle: string
  durationSec: number
  category: string
}

const STORAGE_PREFIX = 'reels_play_queue_v1_'
const MAX_QUEUE_SIZE = 50

function ownerKeyFor(userId: number): string {
  return userId > 0 ? `u_${userId}` : 'guest'
}

function loadFromSession(ownerKey: string): QueueVideoItem[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + ownerKey)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (x): x is QueueVideoItem =>
          Boolean(x) &&
          typeof x.id === 'number' &&
          x.id > 0 &&
          typeof x.title === 'string'
      )
      .slice(0, MAX_QUEUE_SIZE)
  } catch {
    return []
  }
}

function persistToSession(ownerKey: string, items: QueueVideoItem[]): void {
  try {
    sessionStorage.setItem(STORAGE_PREFIX + ownerKey, JSON.stringify(items.slice(0, MAX_QUEUE_SIZE)))
  } catch {
    // ignore storage quota or private mode errors
  }
}

export const playQueueState = reactive<{
  ownerKey: string
  items: QueueVideoItem[]
}>({
  ownerKey: 'guest',
  items: loadFromSession('guest')
})

export function syncQueueOwner(userId: number): void {
  const nextKey = ownerKeyFor(userId)
  if (playQueueState.ownerKey === nextKey) return
  playQueueState.ownerKey = nextKey
  playQueueState.items = loadFromSession(nextKey)
}

export function isInQueue(id: number): boolean {
  return playQueueState.items.some((item) => item.id === id)
}

export function addToQueue(video: ShortVideo | QueueVideoItem): 'added' | 'exists' {
  if (!video || !video.id) return 'exists'
  if (isInQueue(video.id)) return 'exists'
  const snapshot: QueueVideoItem = {
    id: video.id,
    title: video.title,
    posterUrl: video.posterUrl,
    creatorName: video.creatorName,
    creatorHandle: video.creatorHandle,
    durationSec: video.durationSec || 0,
    category: video.category || ''
  }
  playQueueState.items = [...playQueueState.items, snapshot].slice(0, MAX_QUEUE_SIZE)
  persistToSession(playQueueState.ownerKey, playQueueState.items)
  return 'added'
}

export function removeFromQueue(id: number): void {
  const next = playQueueState.items.filter((item) => item.id !== id)
  if (next.length === playQueueState.items.length) return
  playQueueState.items = next
  persistToSession(playQueueState.ownerKey, next)
}

export function promoteQueueItem(id: number): void {
  const idx = playQueueState.items.findIndex((item) => item.id === id)
  if (idx <= 0) return
  const target = playQueueState.items[idx]
  const next = [target, ...playQueueState.items.slice(0, idx), ...playQueueState.items.slice(idx + 1)]
  playQueueState.items = next
  persistToSession(playQueueState.ownerKey, next)
}

export function clearQueue(): void {
  if (playQueueState.items.length === 0) return
  playQueueState.items = []
  persistToSession(playQueueState.ownerKey, [])
}
