import type { StudioVideo } from './client'

export interface StudioWorkItem extends StudioVideo {
  hasCaption?: boolean
  openReportCount?: number
  openAppealCount?: number
}

export interface StudioDraft {
  id: number
  targetVideo: number
  targetVersion: number
  title: string
  category: 'sports' | 'audio' | 'camera' | 'outdoor'
  description: string
  tags: string
  durationSec: number
  original: number | boolean
  updatedAt: string
}

export interface StudioAppeal {
  id: number
  videoId: number
  creatorId: number
  version: number
  sourceStatus: 'REJECTED' | 'OFFLINE'
  reason: string
  status: 'OPEN' | 'UPHELD' | 'REJECTED'
  reply: string
  createdAt: string
  updatedAt: string
  title: string
  category: string
  posterUrl: string
  videoUrl: string
  creatorName: string
  currentStatus: string
  currentVersion: number
  reviewNote: string
}

export interface VideoReport {
  id: number
  videoId: number
  reporterId: number
  reporterName: string
  reason: string
  status: 'OPEN' | 'DISMISSED' | 'ACTIONED'
  note: string
  createdAt: string
  updatedAt: string
  title: string
  category: string
  posterUrl: string
  videoUrl: string
  creatorName: string
  submissionStatus: string | null
  submissionVersion: number | null
  isSeed: boolean
}

export interface ModerationLogEntry {
  id: number
  version: number
  status: string
  note: string
  createdAt: string
  actorName: string
}

export interface BatchDecisionResult {
  ok: boolean
  succeeded: number[]
  conflicts: Array<{ id: number; error: string }>
}

export interface CreatorAnalyticsSummary {
  rangeDays: number
  totalWorks: number
  publicWorks: number
  pendingWorks: number
  totalViews: number
  totalLikes: number
  totalBookmarks: number
  totalComments: number
  totalWatchLater: number
  subscriberCount: number
  uniqueAudience: number
  trackedSessions: number
  totalEffectiveWatchSec: number
  avgWatchSec: number
  avgWatchRatio: number
  completionRate: number
}

export interface CreatorAnalyticsDay {
  date: string
  watchSessions: number
  effectiveWatchSec: number
  likes: number
  comments: number
}

export interface CreatorVideoMetric {
  id: number
  title: string
  category: string
  posterUrl: string
  durationSec: number
  status: string
  version: number
  createdAt: string
  viewCount: number
  likeCount: number
  bookmarkCount: number
  commentCount: number
  watchLaterCount: number
  trackedViewers: number
  effectiveWatchSec: number
  completedViewers: number
  historyVisits: number
  avgWatchSec: number
  avgWatchRatio: number
  completionRate: number
}

export interface CreatorAnalyticsResponse {
  summary: CreatorAnalyticsSummary
  daily: CreatorAnalyticsDay[]
  videos: CreatorVideoMetric[]
}

export interface ReviewStatsResponse {
  pendingCount: number
  publicCount: number
  rejectedCount: number
  offlineCount: number
  openReports: number
  openAppeals: number
  reviewedToday: number
  reviewed7d: number
}

async function studioReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init
  })
  const text = await res.text()
  let data: any = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败 (${res.status})`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return data as T
}

export const studioApi = {
  listWorks: (scope: 'mine' | 'review') =>
    studioReq<{ items: StudioWorkItem[] }>(`/reels/api/local/studio?scope=${scope}`),

  captionUrl: (videoId: number) => `/reels/api/local/studio/captions/${videoId}`,

  // 跨设备草稿
  listDrafts: () => studioReq<{ items: StudioDraft[] }>('/reels/api/local/studio/drafts'),
  saveDraft: (payload: {
    id?: number
    targetVideo?: number
    targetVersion?: number
    title: string
    category: string
    description: string
    tags: string
    durationSec: number
    original: boolean
  }) =>
    studioReq<{ ok: boolean; id: number; draft: StudioDraft }>('/reels/api/local/studio/drafts', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteDraft: (id: number) =>
    studioReq<{ ok: boolean }>('/reels/api/local/studio/drafts/delete', {
      method: 'POST',
      body: JSON.stringify({ id })
    }),

  // 批量审核
  batchDecision: (payload: {
    action: 'approve' | 'reject' | 'offline'
    reason: string
    items: Array<{ id: number; version: number }>
  }) =>
    studioReq<BatchDecisionResult>('/reels/api/local/studio/batch-decision', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  // 审核审计日志
  listLogs: (videoId: number) =>
    studioReq<{ items: ModerationLogEntry[] }>(`/reels/api/local/studio/logs?id=${videoId}`),

  // 创作者申诉与管理员处置
  listAppeals: (scope: 'mine' | 'review') =>
    studioReq<{ items: StudioAppeal[] }>(`/reels/api/local/studio/appeals?scope=${scope}`),
  createAppeal: (id: number, reason: string) =>
    studioReq<{ ok: boolean; appealId: number }>('/reels/api/local/studio/appeals', {
      method: 'POST',
      body: JSON.stringify({ id, reason })
    }),
  resolveAppeal: (payload: {
    appealId: number
    decision: 'uphold_restore' | 'uphold_requeue' | 'reject'
    reply: string
  }) =>
    studioReq<{ ok: boolean }>('/reels/api/local/studio/appeals/resolve', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  // 观众举报与管理员处理
  submitReport: (id: number, reason: string) =>
    studioReq<{ ok: boolean }>('/reels/api/local/studio/report', {
      method: 'POST',
      body: JSON.stringify({ id, reason })
    }),
  listReports: () => studioReq<{ items: VideoReport[] }>('/reels/api/local/studio/reports'),
  handleReport: (payload: { reportId: number; action: 'dismiss' | 'offline'; note: string }) =>
    studioReq<{ ok: boolean; seedLimited?: boolean; message?: string }>(
      '/reels/api/local/studio/reports/handle',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),

  // 创作者数据分析 & 审核台统计
  getAnalytics: (days: 7 | 14 | 30 = 14) =>
    studioReq<CreatorAnalyticsResponse>(`/reels/api/local/studio/analytics?days=${days}`),
  getReviewStats: () => studioReq<ReviewStatsResponse>('/reels/api/local/studio/review-stats')
}
