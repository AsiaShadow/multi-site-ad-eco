export type EditorialStatus = 'DRAFT' | 'PENDING' | 'REJECTED' | 'PUBLISHED' | 'WITHDRAWN'

export interface CoverPreset {
  url: string
  label: string
  channel: 'sports' | 'audio' | 'camera' | 'outdoor'
}

export interface EditorialLog {
  id: number
  submissionId: number
  articleId: number | null
  actorId: number
  actorRole: string
  action: string
  version: number
  note: string
  createdAt: string
}

export interface EditorialSubmission {
  id: number
  authorId: number
  authorName: string
  sourceName: string
  channel: 'sports' | 'audio' | 'camera' | 'outdoor'
  title: string
  summary: string
  content: string
  renderedHtml?: string
  coverImage: string
  tags: string
  tagList: string[]
  readMinutes: number
  status: EditorialStatus
  version: number
  reviewNote: string
  reviewerId: number
  reviewerName: string
  articleId: number | null
  submittedAt: string | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
  logs?: EditorialLog[]
}

export interface ReviewCounts {
  pending: number
  rejected: number
  published: number
  withdrawn: number
}

export interface EditorialDraftPayload {
  id?: number
  version?: number
  channel: 'sports' | 'audio' | 'camera' | 'outdoor'
  title: string
  summary: string
  content: string
  coverImage: string
  tags: string
  sourceName?: string
}

export interface PreviewBlock {
  kind: 'h2' | 'h3' | 'quote' | 'p'
  lines: string[]
}

export const EDITORIAL_STATUS_LABELS: Record<EditorialStatus, string> = {
  DRAFT: '草稿',
  PENDING: '待审核',
  REJECTED: '退回修改',
  PUBLISHED: '已发布',
  WITHDRAWN: '已撤回'
}

export const LOG_ACTION_LABELS: Record<string, string> = {
  SUBMIT: '首次送审',
  RESUBMIT: '修改重提',
  APPROVE: '审批发布',
  REJECT: '退回修改',
  WITHDRAW: '编辑撤稿',
  RESTORE: '恢复发布'
}

export function parsePreviewBlocks(raw: string): PreviewBlock[] {
  const normalized = (raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
  if (!normalized) return []
  return normalized
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block): PreviewBlock => {
      if (block.startsWith('### ')) {
        return { kind: 'h3', lines: [block.slice(4).trim()] }
      }
      if (block.startsWith('## ')) {
        return { kind: 'h2', lines: [block.slice(3).trim()] }
      }
      if (block.startsWith('> ')) {
        const cleaned = block.replace(/^>\s?/gm, '')
        return { kind: 'quote', lines: cleaned.split('\n') }
      }
      return { kind: 'p', lines: block.split('\n') }
    })
}

export function estimateMinutes(raw: string): number {
  const len = (raw || '').replace(/\s+/g, '').length
  return Math.max(1, Math.min(30, Math.ceil(Math.max(1, len) / 320)))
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
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    const err: any = new Error(data?.error || `请求失败 (${res.status})`)
    err.status = res.status
    throw err
  }
  return data as T
}

export const editorialApi = {
  listMine: () =>
    req<{ items: EditorialSubmission[]; covers: CoverPreset[] }>('/news/api/local/editorial?scope=mine'),
  listReview: (status = 'ALL') => {
    const sp = new URLSearchParams({ scope: 'review' })
    if (status && status !== 'ALL') sp.set('status', status)
    return req<{ items: EditorialSubmission[]; counts: ReviewCounts; covers: CoverPreset[] }>(
      `/news/api/local/editorial?${sp.toString()}`
    )
  },
  getDetail: (id: number) =>
    req<{ item: EditorialSubmission }>(`/news/api/local/editorial/${id}`),
  saveDraft: (payload: EditorialDraftPayload) =>
    req<{ item: EditorialSubmission }>('/news/api/local/editorial/draft', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  submit: (payload: EditorialDraftPayload) =>
    req<{ item: EditorialSubmission }>('/news/api/local/editorial/submit', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteDraft: (id: number) =>
    req<{ ok: boolean }>('/news/api/local/editorial/delete', {
      method: 'POST',
      body: JSON.stringify({ id })
    }),
  decide: (payload: {
    id: number
    version: number
    action: 'approve' | 'reject' | 'withdraw' | 'restore'
    reason?: string
  }) =>
    req<{ item: EditorialSubmission; articleId: number | null }>('/news/api/local/editorial/decision', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
}
