import fs from 'node:fs'
import path from 'node:path'
import OpenAI from 'openai'
import type {
  ChatCompletionContentPart,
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
  durationMs: number
  promptTokens: number | null
  completionTokens: number | null
  model: string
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

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

export function imageFileToDataUrl(absImagePath: string): string {
  const ext = path.extname(absImagePath).toLowerCase()
  const mime = MIME_BY_EXT[ext] ?? 'image/jpeg'
  const buf = fs.readFileSync(absImagePath)
  return `data:${mime};base64,${buf.toString('base64')}`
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

export async function testEndpointConnection(
  endpoint: EndpointRow,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<TestConnectionResult> {
  const started = Date.now()
  const client = createClient(endpoint, apiKey)
  try {
    await client.chat.completions.create(
      {
        model: endpoint.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
      },
      { signal },
    )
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

  const response = await client.chat.completions.create(
    {
      model: params.endpoint.model,
      messages,
      ...(params.endpoint.maxTokens != null ? { max_tokens: params.endpoint.maxTokens } : {}),
      ...(params.endpoint.temperature != null ? { temperature: params.endpoint.temperature } : {}),
    },
    { signal: params.signal },
  )

  const caption = response.choices[0]?.message?.content?.trim() ?? ''
  if (!caption) {
    throw new Error('模型没有返回描述内容')
  }

  return {
    caption,
    durationMs: Date.now() - started,
    promptTokens: response.usage?.prompt_tokens ?? null,
    completionTokens: response.usage?.completion_tokens ?? null,
    model: response.model || params.endpoint.model,
  }
}

export async function* streamTrialChat(params: {
  endpoint: EndpointRow
  apiKey?: string
  systemPrompt: string
  turns: TrialChatTurn[]
  signal?: AbortSignal
}): AsyncGenerator<string, { fullText: string; durationMs: number; model: string }> {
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

  const stream = await client.chat.completions.create(
    {
      model: params.endpoint.model,
      messages,
      stream: true,
      ...(params.endpoint.maxTokens != null ? { max_tokens: params.endpoint.maxTokens } : {}),
      ...(params.endpoint.temperature != null ? { temperature: params.endpoint.temperature } : {}),
    },
    { signal: params.signal },
  )

  let fullText = ''
  let model = params.endpoint.model
  for await (const chunk of stream) {
    if (chunk.model) model = chunk.model
    const delta = chunk.choices[0]?.delta?.content
    if (delta) {
      fullText += delta
      yield delta
    }
  }

  return {
    fullText: fullText.trim(),
    durationMs: Date.now() - started,
    model,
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
  const response = await client.chat.completions.create(
    {
      model: params.endpoint.model,
      temperature: 0.2,
      max_tokens: 120,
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
    },
    { signal: params.signal },
  )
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

  const response = await client.chat.completions.create(
    {
      model: params.endpoint.model,
      temperature: 0,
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
    },
    { signal: params.signal },
  )

  const rawText = response.choices[0]?.message?.content?.trim() ?? ''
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
