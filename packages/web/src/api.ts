import type { AppType } from '@dataset-factory/server'
import { hc } from 'hono/client'

export const apiClient = hc<AppType>('/api')

export interface EndpointItem {
  id: string
  name: string
  baseUrl: string
  model: string
  isDefault: boolean
  concurrency: number
  timeoutSec: number
  maxTokens: number | null
  temperature: number | null
  enableThinking?: boolean | null
  extraBody?: Record<string, unknown> | null
  hasApiKey: boolean
}

export interface StrategyItem {
  id: string
  name: string
  description: string
  endpointId: string | null
  skillIds: string[]
  updatedAt: string
  body: string
}

export interface SkillSummary {
  id: string
  description: string
  files: string[]
}

export interface SkillDetail extends SkillSummary {
  fileContents: Record<string, string>
}

export interface SessionMessage {
  id: string
  sessionId: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string | null
  reasoningMs?: number | null
  imageRelPath: string | null
  modelUsed: string | null
  durationMs: number | null
  suggestedRule: string | null
  ruleApplied: boolean
  createdAt: string
}

export interface TrialSession {
  id: string
  strategyId: string
  title: string
  overrideEndpointId: string | null
  messages: SessionMessage[]
}

export interface WorkspaceItem {
  id: string
  name: string
  rootPath: string
  createdAt: string
  updatedAt: string
}

export interface BatchStats {
  total: number
  done: number
  queued: number
  running: number
  failed: number
  missing: number
  valid: number
  progressPct: number
}

export interface BatchWithStats {
  id: string
  workspaceId: string
  name: string
  tag: string
  strategyId: string
  status: 'idle' | 'running' | 'paused' | 'completed'
  createdAt: string
  updatedAt: string
  stats: BatchStats
}

export interface BatchItemRecord {
  id: string
  batchId: string
  relPath: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'missing'
  caption: string
  reasoning?: string | null
  reasoningMs?: number | null
  error: string
  durationMs: number | null
  promptTokens: number | null
  completionTokens: number | null
  modelUsed: string | null
  strategyName: string | null
  updatedAt: string
}

export interface EvalDimension {
  id: string
  name: string
  weight: number
  enabled: boolean
  rubric1: string
  rubric2: string
  rubric3: string
}

export interface EvalConfig {
  workspaceId: string
  endpointId: string | null
  dimensions: EvalDimension[]
  batchIds: string[]
  lowScoreThreshold: number
  flagAnyOnePoint: boolean
  updatedAt: string
}

export interface EvalBatchSummary {
  batchId: string
  batchName: string
  avgScore: number
  scoredCount: number
  onePointCount: number
  threePointRate: number
  dimAverages: Record<string, number>
}

export interface EvalItemScoreDetail {
  batchId: string
  weightedScore: number
  dimScores: Record<string, number>
  hasOnePoint: boolean
  comment: string
  modelUsed: string
}

export interface EvalItemRowSummary {
  relPath: string
  isLowScore: boolean
  reviewed: boolean
  adoptedBatchId: string | null
  note: string
  scoresByBatch: Record<string, EvalItemScoreDetail>
}

export interface EvalSummary {
  config: EvalConfig
  totalItems: number
  scoredItems: number
  lowScoreCount: number
  pendingReviewCount: number
  reviewedCount: number
  adoptedCount: number
  bestBatchId: string | null
  weakestDimId: string | null
  batches: EvalBatchSummary[]
  items: EvalItemRowSummary[]
}

export function getAttachmentUrl(imageRelPath: string): string {
  const [sessionId = '', ...rest] = imageRelPath.split('/')
  const encodedRest = rest.map((seg) => encodeURIComponent(seg)).join('/')
  return `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodedRest}`
}

export function getWorkspaceMediaUrl(workspaceId: string, relPath: string, thumb = false): string {
  const params = new URLSearchParams({ path: relPath })
  if (thumb) params.set('thumb', '1')
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/media?${params.toString()}`
}

export async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`)
  }
  return data
}

export interface StreamChatCallbacks {
  onUser?: (msg: SessionMessage) => void
  onReasoning?: (text: string) => void
  onDelta?: (text: string) => void
  onDone?: (msg: SessionMessage) => void
  onError?: (error: string) => void
}

export async function streamSessionChat(
  sessionId: string,
  payload: {
    content: string
    imageRelPath?: string | null
    overrideEndpointId?: string | null
  },
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(errBody.error || `对话请求失败 (${res.status})`)
  }
  if (!res.body) {
    throw new Error('响应流为空')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let currentEvent = 'message'

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim()
        if (!raw) continue
        try {
          const parsed = JSON.parse(raw)
          if (currentEvent === 'user') callbacks.onUser?.(parsed as SessionMessage)
          else if (currentEvent === 'reasoning') callbacks.onReasoning?.(String(parsed.text ?? ''))
          else if (currentEvent === 'delta') callbacks.onDelta?.(String(parsed.text ?? ''))
          else if (currentEvent === 'done') callbacks.onDone?.(parsed as SessionMessage)
          else if (currentEvent === 'error') callbacks.onError?.(String(parsed.error ?? '未知错误'))
        } catch {
          // ignore malformed event chunks
        }
      } else if (line === '') {
        currentEvent = 'message'
      }
    }
  }
}

export interface ActiveBatchStream {
  itemId: string
  relPath: string
  reasoning: string
  caption: string
}
