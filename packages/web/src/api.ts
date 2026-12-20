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

export function getAttachmentUrl(imageRelPath: string): string {
  const [sessionId = '', ...rest] = imageRelPath.split('/')
  const encodedRest = rest.map((seg) => encodeURIComponent(seg)).join('/')
  return `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodedRest}`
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
