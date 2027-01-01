import { ref } from 'vue'

export const WATCH_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

export interface WatchPlaybackPrefs {
  speed: number
  autoNext: boolean
  volume: number
  muted: boolean
  theater: boolean
  loop: boolean
  captionsOn: boolean
}

const PREFS_KEY = 'reels_watch_prefs_v1'
const LEGACY_SPEED_KEY = 'reels_watch_speed'
const LEGACY_AUTONEXT_KEY = 'reels_auto_next'

export const DEFAULT_WATCH_PREFS: WatchPlaybackPrefs = {
  speed: 1,
  autoNext: true,
  volume: 1,
  muted: false,
  theater: false,
  loop: false,
  captionsOn: true
}

export const prefsStorageFallback = ref(false)

function clampVolume(v: unknown, fallback = 1): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100))
}

function normalizeSpeed(v: unknown, fallback = 1): number {
  const n = Number(v)
  return (WATCH_SPEED_OPTIONS as readonly number[]).includes(n) ? n : fallback
}

export function loadWatchPrefs(): WatchPlaybackPrefs {
  const base: WatchPlaybackPrefs = { ...DEFAULT_WATCH_PREFS }
  try {
    const legacySpeed = localStorage.getItem(LEGACY_SPEED_KEY)
    if (legacySpeed !== null) base.speed = normalizeSpeed(legacySpeed, 1)
    const legacyAuto = localStorage.getItem(LEGACY_AUTONEXT_KEY)
    if (legacyAuto !== null) base.autoNext = legacyAuto === '1'

    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        if ('speed' in parsed) base.speed = normalizeSpeed(parsed.speed, base.speed)
        if (typeof parsed.autoNext === 'boolean') base.autoNext = parsed.autoNext
        if ('volume' in parsed) base.volume = clampVolume(parsed.volume, base.volume)
        if (typeof parsed.muted === 'boolean') base.muted = parsed.muted
        if (typeof parsed.theater === 'boolean') base.theater = parsed.theater
        if (typeof parsed.loop === 'boolean') base.loop = parsed.loop
        if (typeof parsed.captionsOn === 'boolean') base.captionsOn = parsed.captionsOn
      }
    }
  } catch {
    prefsStorageFallback.value = true
  }
  return base
}

export function saveWatchPrefs(prefs: WatchPlaybackPrefs): boolean {
  const clean: WatchPlaybackPrefs = {
    speed: normalizeSpeed(prefs.speed, 1),
    autoNext: Boolean(prefs.autoNext),
    volume: clampVolume(prefs.volume, 1),
    muted: Boolean(prefs.muted),
    theater: Boolean(prefs.theater),
    loop: Boolean(prefs.loop),
    captionsOn: Boolean(prefs.captionsOn)
  }
  try {
    localStorage.setItem(LEGACY_SPEED_KEY, String(clean.speed))
    localStorage.setItem(LEGACY_AUTONEXT_KEY, clean.autoNext ? '1' : '0')
    localStorage.setItem(PREFS_KEY, JSON.stringify(clean))
    prefsStorageFallback.value = false
    return true
  } catch {
    prefsStorageFallback.value = true
    return false
  }
}
