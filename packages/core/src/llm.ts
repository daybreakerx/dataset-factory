import fs from 'node:fs'
import path from 'node:path'
import OpenAI from 'openai'
import type {
  ChatCompletionContentPart,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
} from 'openai/resources/chat/completions'
import { z } from 'zod'
import type { EndpointRow } from './db/schema.js'
import { redactSecrets } from './secrets.js'

export interface EvalDimension {
  id: string
  name: string
  weight: number
  enabled: boolean
  rubric1: string
  rubric2: string
  rubric3: string
}

export interface LabelImageResult {
  caption: string
  reasoning?: string | null
  reasoningMs?: number | null
  durationMs: number
  promptTokens: number | null
  completionTokens: number | null
  model: string
}

export class LabelImageError extends Error {
  constructor(
    message: string,
    readonly reasoning: string | null = null,
    readonly reasoningMs: number | null = null,
  ) {
    super(message)
    this.name = 'LabelImageError'
  }
}

export interface EvaluateCaptionResult {
  dimScores: Record<string, 1 | 2 | 3>
  comment: string
  model: string
}

export interface TestConnectionResult {
  ok: boolean
  latencyMs: number
  error?: string
}

export interface TrialChatTurn {
  role: 'user' | 'assistant'
  content: string
  absImagePath?: string | null
}

export interface StreamChatDelta {
  kind: 'reasoning' | 'content'
  text: string
}

export interface StreamTrialChatResult {
  fullText: string
  reasoning: string
  durationMs: number
  reasoningMs: number | null
  model: string
  finishReason: string | null
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

const RESERVED_EXTRA_BODY_KEYS = new Set(['model', 'messages', 'stream'])

export function imageFileToDataUrl(absImagePath: string): string {
  const ext = path.extname(absImagePath).toLowerCase()
  const mime = MIME_BY_EXT[ext] ?? 'image/jpeg'
  const buf = fs.readFileSync(absImagePath)
  return `data:${mime};base64,${buf.toString('base64')}`
}

export function buildExtraBody(endpoint: EndpointRow): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {}
  if (endpoint.extraBodyJson?.trim()) {
    try {
      const parsed = JSON.parse(endpoint.extraBodyJson) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (!RESERVED_EXTRA_BODY_KEYS.has(k)) {
            extra[k] = v
          }
        }
      }
    } catch {
      // Ignore malformed stored extra_body_json instead of crashing calls
    }
  }
  if (endpoint.enableThinking !== null && endpoint.enableThinking !== undefined) {
    extra.enable_thinking = endpoint.enableThinking
  }
  return Object.keys(extra).length > 0 ? extra : undefined
}

function extractReasoningText(source: unknown): string {
  if (!source || typeof source !== 'object') return ''
  const record = source as Record<string, unknown>
  if (typeof record.reasoning_content === 'string') return record.reasoning_content
  if (typeof record.reasoning === 'string') return record.reasoning
  return ''
}

function formatEmptyContentError(finishReason: string | null, hasReasoning: boolean): string {
  if (finishReason === 'length' && hasReasoning) {
    return '模型输出被 max_tokens 截断，思考过程耗尽了输出预算；请调大 max_tokens 或关闭思考模式'
  }
  if (finishReason === 'length') {
    return '模型输出被 max_tokens 截断，未返回正文内容；请调大 max_tokens'
  }
  if (finishReason) {
    return `模型没有返回描述内容（finish_reason=${finishReason}）`
  }
  return '模型没有返回描述内容'
}

function createClient(endpoint: EndpointRow, apiKey?: string): OpenAI {
  return new OpenAI({
    baseURL: endpoint.baseUrl,
    apiKey: apiKey || 'no-key-configured',
    timeout: endpoint.timeoutSec * 1000,
    maxRetries: 0,
  })
}

export function buildSystemPrompt(strategyBody: string, skillContext: string): string {
  const trimmedBody = strategyBody.trim()
  const trimmedSkills = skillContext.trim()
  if (!trimmedSkills) return trimmedBody
  return `${trimmedBody}\n\n---\n\n以下是必须遵守的参考技能规范：\n\n${trimmedSkills}`
}

function isThinkingEnabled(extraBody: Record<string, unknown> | undefined): boolean {
  if (extraBody?.enable_thinking === true) return true
  const templateKwargs = extraBody?.chat_template_kwargs
  return Boolean(
    templateKwargs &&
      typeof templateKwargs === 'object' &&
      (templateKwargs as Record<string, unknown>).enable_thinking === true,
  )
}

export async function testEndpointConnection(
  endpoint: EndpointRow,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<TestConnectionResult> {
  const started = Date.now()
  const client = createClient(endpoint, apiKey)
  const extraBody = buildExtraBody(endpoint)
  const payload = {
    ...(extraBody ?? {}),
    model: endpoint.model,
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: 1,
  } as ChatCompletionCreateParamsNonStreaming
  try {
    await client.chat.completions.create(payload, { signal })
    return { ok: true, latencyMs: Date.now() - started }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: redactSecrets(rawMsg, apiKey ? [apiKey] : []),
    }
  }
}

export async function labelImage(params: {
  endpoint: EndpointRow
  apiKey?: string
  systemPrompt: string
  userPrompt?: string
  absImagePath: string
  signal?: AbortSignal
  onDelta?: (delta: StreamChatDelta) => void
}): Promise<LabelImageResult> {
  const started = Date.now()
  const client = createClient(params.endpoint, params.apiKey)
  const dataUrl = imageFileToDataUrl(params.absImagePath)

  const messages: ChatCompletionMessageParam[] = []
  if (params.systemPrompt.trim()) {
    messages.push({ role: 'system', content: params.systemPrompt.trim() })
  }
  messages.push({
    role: 'user',
    content: [
      { type: 'text', text: params.userPrompt?.trim() || '请根据要求为这张图片生成训练描述。' },
      { type: 'image_url', image_url: { url: dataUrl } },
    ],
  })

  const extraBody = buildExtraBody(params.endpoint)
  const payload = {
    ...(extraBody ?? {}),
    model: params.endpoint.model,
    messages,
    stream: true,
    ...(params.endpoint.maxTokens != null ? { max_tokens: params.endpoint.maxTokens } : {}),
    ...(params.endpoint.temperature != null ? { temperature: params.endpoint.temperature } : {}),
  } as ChatCompletionCreateParamsStreaming

  const createAbortError = () => new DOMException('The operation was aborted.', 'AbortError')
  if (params.signal?.aborted) {
    throw createAbortError()
  }

  const requestController = new AbortController()
  const onExternalAbort = () => requestController.abort()
  params.signal?.addEventListener('abort', onExternalAbort, { once: true })

  const idleTimeoutMs = params.endpoint.timeoutSec > 0 ? params.endpoint.timeoutSec * 1000 : 0
  let idleTimedOut = false
  let idleTimer: ReturnType<typeof setTimeout> | null = null

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
  }
  const resetIdleTimer = () => {
    clearIdleTimer()
    if (idleTimeoutMs > 0) {
      idleTimer = setTimeout(() => {
        idleTimedOut = true
        requestController.abort()
      }, idleTimeoutMs)
    }
  }
  const formatIdleTimeoutError = () =>
    new Error(`流式输出超时（超过 ${params.endpoint.timeoutSec}s 未收到新数据）`)

  let fullText = ''
  let reasoning = ''
  let reasoningMs: number | null = null
  let model = params.endpoint.model
  let finishReason: string | null = null
  let promptTokens: number | null = null
  let completionTokens: number | null = null

  try {
    resetIdleTimer()
    const stream = await client.chat.completions.create(payload, {
      signal: requestController.signal,
    })
    resetIdleTimer()

    for await (const chunk of stream) {
      if (params.signal?.aborted) {
        throw createAbortError()
      }
      if (idleTimedOut) {
        throw formatIdleTimeoutError()
      }
      if (chunk.model) model = chunk.model
      if (chunk.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens
        completionTokens = chunk.usage.completion_tokens ?? completionTokens
      }
      const choice = chunk.choices[0]
      if (choice?.finish_reason) {
        finishReason = String(choice.finish_reason)
      }
      const delta = choice?.delta
      const reasoningChunk = extractReasoningText(delta)
      if (reasoningChunk) {
        resetIdleTimer()
        reasoning += reasoningChunk
        params.onDelta?.({ kind: 'reasoning', text: reasoningChunk })
      }
      const contentChunk = delta?.content
      if (contentChunk) {
        resetIdleTimer()
        if (reasoning && reasoningMs === null) {
          reasoningMs = Date.now() - started
        }
        fullText += contentChunk
        params.onDelta?.({ kind: 'content', text: contentChunk })
      }
    }

    if (params.signal?.aborted) {
      throw createAbortError()
    }
    if (idleTimedOut) {
      throw formatIdleTimeoutError()
    }
  } catch (err) {
    if (params.signal?.aborted) {
      throw createAbortError()
    }
    if (idleTimedOut) {
      throw formatIdleTimeoutError()
    }
    throw err
  } finally {
    clearIdleTimer()
    params.signal?.removeEventListener('abort', onExternalAbort)
  }

  const durationMs = Date.now() - started
  const trimmedReasoning = reasoning.trim()
  if (trimmedReasoning && reasoningMs === null) {
    reasoningMs = durationMs
  }

  const caption = fullText.trim()
  if (!caption) {
    throw new LabelImageError(
      formatEmptyContentError(finishReason, trimmedReasoning.length > 0),
      trimmedReasoning || null,
      trimmedReasoning ? reasoningMs : null,
    )
  }

  return {
    caption,
    reasoning: trimmedReasoning || null,
    reasoningMs: trimmedReasoning ? reasoningMs : null,
    durationMs,
    promptTokens,
    completionTokens,
    model,
  }
}

export async function* streamTrialChat(params: {
  endpoint: EndpointRow
  apiKey?: string
  systemPrompt: string
  turns: TrialChatTurn[]
  signal?: AbortSignal
}): AsyncGenerator<StreamChatDelta, StreamTrialChatResult> {
  const started = Date.now()
  const client = createClient(params.endpoint, params.apiKey)

  const messages: ChatCompletionMessageParam[] = []
  if (params.systemPrompt.trim()) {
    messages.push({ role: 'system', content: params.systemPrompt.trim() })
  }

  for (const turn of params.turns) {
    if (turn.role === 'assistant') {
      messages.push({ role: 'assistant', content: turn.content })
    } else if (turn.absImagePath && fs.existsSync(turn.absImagePath)) {
      const parts: ChatCompletionContentPart[] = [
        { type: 'text', text: turn.content || '请为这张图片生成描述。' },
        { type: 'image_url', image_url: { url: imageFileToDataUrl(turn.absImagePath) } },
      ]
      messages.push({ role: 'user', content: parts })
    } else {
      messages.push({ role: 'user', content: turn.content })
    }
  }

  const extraBody = buildExtraBody(params.endpoint)
  const payload = {
    ...(extraBody ?? {}),
    model: params.endpoint.model,
    messages,
    stream: true,
    ...(params.endpoint.maxTokens != null ? { max_tokens: params.endpoint.maxTokens } : {}),
    ...(params.endpoint.temperature != null ? { temperature: params.endpoint.temperature } : {}),
  } as ChatCompletionCreateParamsStreaming

  const stream = await client.chat.completions.create(payload, { signal: params.signal })

  let fullText = ''
  let reasoning = ''
  let reasoningMs: number | null = null
  let model = params.endpoint.model
  let finishReason: string | null = null

  for await (const chunk of stream) {
    if (chunk.model) model = chunk.model
    const choice = chunk.choices[0]
    if (choice?.finish_reason) {
      finishReason = String(choice.finish_reason)
    }
    const delta = choice?.delta
    const reasoningChunk = extractReasoningText(delta)
    if (reasoningChunk) {
      reasoning += reasoningChunk
      yield { kind: 'reasoning', text: reasoningChunk }
    }
    const contentChunk = delta?.content
    if (contentChunk) {
      if (reasoning && reasoningMs === null) {
        reasoningMs = Date.now() - started
      }
      fullText += contentChunk
      yield { kind: 'content', text: contentChunk }
    }
  }

  const durationMs = Date.now() - started
  if (reasoning && reasoningMs === null) {
    reasoningMs = durationMs
  }

  return {
    fullText: fullText.trim(),
    reasoning: reasoning.trim(),
    durationMs,
    reasoningMs,
    model,
    finishReason,
  }
}

export async function summarizeRule(params: {
  endpoint: EndpointRow
  apiKey?: string
  instruction: string
  existingPrompt: string
  signal?: AbortSignal
}): Promise<string> {
  const client = createClient(params.endpoint, params.apiKey)
  const extraBody = buildExtraBody(params.endpoint)
  const minBudget = isThinkingEnabled(extraBody) ? 2048 : 1024
  const maxTokens =
    params.endpoint.maxTokens != null ? Math.max(params.endpoint.maxTokens, minBudget) : minBudget

  const payload = {
    ...(extraBody ?? {}),
    model: params.endpoint.model,
    temperature: 0.2,
    max_tokens: maxTokens,
    messages: [
      {
        role: 'system',
        content:
          '你是提示词整理助手。请把用户对图片描述的修改意见提炼成一条可直接追加到打标提示词里的简洁中文规则。要求：一句话、不超过 40 字、不要序号、不要引号、不要多余解释。',
      },
      {
        role: 'user',
        content: `现有提示词：\n${params.existingPrompt}\n\n用户修改意见：\n${params.instruction}\n\n请输出提炼后的单条规则：`,
      },
    ],
  } as ChatCompletionCreateParamsNonStreaming

  const response = await client.chat.completions.create(payload, { signal: params.signal })
  const rule = response.choices[0]?.message?.content?.trim() ?? ''
  if (!rule) {
    return params.instruction.trim()
  }
  return rule
    .replace(/^[-*•\d.\s]+/, '')
    .replace(/^["「『]|["」』]$/g, '')
    .trim()
}

const EvalResponseSchema = z.object({
  scores: z.record(z.string(), z.number().int().min(1).max(3)),
  comment: z.string().default(''),
})

function extractJsonObject(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenced ? fenced[1] : raw)?.trim() ?? ''
  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error(`Judge response did not contain JSON object: ${raw.slice(0, 200)}`)
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as unknown
}

export async function evaluateCaption(params: {
  endpoint: EndpointRow
  apiKey?: string
  absImagePath: string
  caption: string
  dimensions: EvalDimension[]
  signal?: AbortSignal
}): Promise<EvaluateCaptionResult> {
  const enabledDims = params.dimensions.filter((d) => d.enabled)
  if (enabledDims.length === 0) {
    throw new Error('至少需要启用一个评分维度')
  }

  const rubricText = enabledDims
    .map(
      (d) =>
        `- ${d.id}（${d.name}）：\n  - 1 分：${d.rubric1}\n  - 2 分：${d.rubric2}\n  - 3 分：${d.rubric3}`,
    )
    .join('\n')

  const client = createClient(params.endpoint, params.apiKey)
  const dataUrl = imageFileToDataUrl(params.absImagePath)
  const extraBody = buildExtraBody(params.endpoint)

  const payload = {
    ...(extraBody ?? {}),
    model: params.endpoint.model,
    temperature: 0,
    ...(params.endpoint.maxTokens != null ? { max_tokens: params.endpoint.maxTokens } : {}),
    messages: [
      {
        role: 'system',
        content: [
          '你是严格的 LoRA 训练图片描述质检裁判。请对照原图与给定描述，按 3 分制（仅允许整数 1、2、3）逐维度打分，并给出简短中文评语。',
          '评分维度与标准：',
          rubricText,
          '',
          '严格只输出如下 JSON 格式，不要输出任何额外文字：',
          `{"scores": {${enabledDims.map((d) => `"${d.id}": 1|2|3`).join(', ')}}, "comment": "一句话指出主要优缺点或硬伤"}`,
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: `待评测描述：\n${params.caption}` },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  } as ChatCompletionCreateParamsNonStreaming

  const response = await client.chat.completions.create(payload, { signal: params.signal })

  const choice = response.choices[0]
  const rawText = choice?.message?.content?.trim() ?? ''
  if (!rawText) {
    const finishReason = choice?.finish_reason ?? null
    const hasReasoning = extractReasoningText(choice?.message).trim().length > 0
    throw new Error(formatEmptyContentError(finishReason, hasReasoning))
  }
  const parsed = EvalResponseSchema.parse(extractJsonObject(rawText))

  const dimScores: Record<string, 1 | 2 | 3> = {}
  for (const dim of enabledDims) {
    const val = parsed.scores[dim.id]
    if (val !== 1 && val !== 2 && val !== 3) {
      throw new Error(`Judge missing valid 1-3 score for dimension "${dim.id}"`)
    }
    dimScores[dim.id] = val
  }

  return {
    dimScores,
    comment: parsed.comment.trim(),
    model: response.model || params.endpoint.model,
  }
}
