export interface SavedReadPosition {
  id: number
  title: string
  channel: string
  pct: number
  scrollY: number
  updatedAt: number
}

const STORAGE_KEY = 'tidenews_read_memory_v1'
const MAX_ENTRIES = 40

function scopeKey(userId: number): string {
  return userId > 0 ? `u:${userId}` : 'guest'
}

function readAllScopes(): Record<string, SavedReadPosition[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAllScopes(data: Record<string, SavedReadPosition[]>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // ignore storage quota or private mode errors
  }
}

export function listReadMemory(userId: number): SavedReadPosition[] {
  const scopes = readAllScopes()
  const rows = scopes[scopeKey(userId)]
  if (!Array.isArray(rows)) return []
  return rows.filter(
    (item): item is SavedReadPosition =>
      Boolean(item) &&
      typeof item.id === 'number' &&
      item.id > 0 &&
      typeof item.pct === 'number' &&
      Number.isFinite(item.pct)
  )
}

export function getReadMemory(userId: number, articleId: number): SavedReadPosition | null {
  return listReadMemory(userId).find((item) => item.id === articleId) || null
}

export function getReadMemoryMap(userId: number): Record<number, SavedReadPosition> {
  const map: Record<number, SavedReadPosition> = {}
  for (const item of listReadMemory(userId)) {
    map[item.id] = item
  }
  return map
}

export function getLatestResumeMemory(userId: number): SavedReadPosition | null {
  return listReadMemory(userId).find((item) => item.pct > 5 && item.pct < 96) || null
}

export function saveReadMemory(
  userId: number,
  entry: Omit<SavedReadPosition, 'updatedAt'>,
  historyPaused: boolean
): void {
  if (historyPaused || entry.id <= 0) return
  const pct = Math.min(100, Math.max(0, Math.round(entry.pct)))
  const scrollY = Math.max(0, Math.round(entry.scrollY))
  if (pct < 4 && scrollY < 160) return
  const scopes = readAllScopes()
  const key = scopeKey(userId)
  const existing = Array.isArray(scopes[key]) ? scopes[key] : []
  const next: SavedReadPosition[] = [
    { ...entry, pct, scrollY, updatedAt: Date.now() },
    ...existing.filter((item) => item.id !== entry.id)
  ].slice(0, MAX_ENTRIES)
  scopes[key] = next
  writeAllScopes(scopes)
}

export function removeReadMemory(userId: number, articleId: number): void {
  const scopes = readAllScopes()
  const key = scopeKey(userId)
  if (!Array.isArray(scopes[key])) return
  scopes[key] = scopes[key].filter((item) => item.id !== articleId)
  writeAllScopes(scopes)
}

export function clearReadMemory(userId: number): void {
  const scopes = readAllScopes()
  delete scopes[scopeKey(userId)]
  writeAllScopes(scopes)
}
