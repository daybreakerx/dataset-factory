import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type EndpointRow,
  buildExtraBody,
  createCoreContext,
  ensureSchemaMigrations,
  labelImage,
  streamTrialChat,
  summarizeRule,
  testEndpointConnection,
} from '../src/index.js'

const mockCreate = vi.hoisted(() => vi.fn())

vi.mock('openai', () => ({
  default: class MockOpenAI {
    chat = {
      completions: {
        create: mockCreate,
      },
    }
  },
}))

function makeEndpoint(overrides: Partial<EndpointRow> = {}): EndpointRow {
  const now = new Date().toISOString()
  return {
    id: 'ep_test',
    name: 'Test Endpoint',
    baseUrl: 'http://127.0.0.1:9999/v1',
    model: 'qwen-vl-thinking',
    isDefault: true,
    concurrency: 2,
    timeoutSec: 60,
    maxTokens: null,
    temperature: null,
    enableThinking: null,
    extraBodyJson: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('LLM thinking mode, extra_body, and SQLite migrations', () => {
  let tmpData: string
  let tmpImgPath: string

  beforeEach(async () => {
    mockCreate.mockReset()
    tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-llm-'))
    tmpImgPath = path.join(tmpData, 'sample.png')
    await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 90, g: 120, b: 255 } },
    })
      .png()
      .toFile(tmpImgPath)
  })

  afterEach(() => {
    fs.rmSync(tmpData, { recursive: true, force: true })
  })

  it('builds extraBody safely with enableThinking precedence and reserved-key stripping', () => {
    expect(buildExtraBody(makeEndpoint())).toBeUndefined()

    const ep = makeEndpoint({
      enableThinking: false,
      extraBodyJson: JSON.stringify({
        enable_thinking: true,
        top_p: 0.85,
        model: 'evil-override',
        messages: [],
        stream: true,
      }),
    })
    expect(buildExtraBody(ep)).toEqual({
      top_p: 0.85,
      enable_thinking: false,
    })

    const malformed = makeEndpoint({ extraBodyJson: '{not valid json', enableThinking: true })
    expect(buildExtraBody(malformed)).toEqual({ enable_thinking: true })
  })

  it('streams reasoning_content and content deltas with reasoningMs measurement', async () => {
    mockCreate.mockImplementationOnce(async function* () {
      yield {
        model: 'qwen-vl-thinking',
        choices: [{ delta: { reasoning_content: '先观察主体，' }, finish_reason: null }],
      }
      yield {
        model: 'qwen-vl-thinking',
        choices: [{ delta: { reasoning_content: '再描述光线。' }, finish_reason: null }],
      }
      yield {
        model: 'qwen-vl-thinking',
        choices: [{ delta: { content: '柔和侧光下的蓝色方块。' }, finish_reason: 'stop' }],
      }
    })

    const ac = new AbortController()
    const ep = makeEndpoint({ enableThinking: true, extraBodyJson: JSON.stringify({ top_p: 0.9 }) })
    const gen = streamTrialChat({
      endpoint: ep,
      systemPrompt: 'sys',
      turns: [{ role: 'user', content: '描述图片' }],
      signal: ac.signal,
    })

    const events: Array<{ kind: string; text: string }> = []
    let next = await gen.next()
    while (!next.done) {
      events.push(next.value)
      next = await gen.next()
    }

    expect(events).toEqual([
      { kind: 'reasoning', text: '先观察主体，' },
      { kind: 'reasoning', text: '再描述光线。' },
      { kind: 'content', text: '柔和侧光下的蓝色方块。' },
    ])
    expect(next.value.fullText).toBe('柔和侧光下的蓝色方块。')
    expect(next.value.reasoning).toBe('先观察主体，再描述光线。')
    expect(next.value.reasoningMs).not.toBeNull()
    expect(next.value.finishReason).toBe('stop')

    const [payload, reqOpts] = mockCreate.mock.calls[0] ?? []
    expect(payload).toMatchObject({
      model: 'qwen-vl-thinking',
      stream: true,
      enable_thinking: true,
      top_p: 0.9,
    })
    expect(reqOpts).toEqual({ signal: ac.signal })
  })

  it('reports actionable error when thinking exhausts max_tokens in labelImage', async () => {
    mockCreate.mockResolvedValueOnce({
      model: 'qwen-vl-thinking',
      choices: [
        {
          finish_reason: 'length',
          message: { content: '', reasoning_content: '一直在思考……' },
        },
      ],
    })

    await expect(
      labelImage({
        endpoint: makeEndpoint({ maxTokens: 128, enableThinking: true }),
        systemPrompt: 'sys',
        absImagePath: tmpImgPath,
      }),
    ).rejects.toThrow(/max_tokens|思考过程/)
  })

  it('applies endpoint thinking and extraBody settings in testEndpointConnection', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: '' } }] })
    const ac = new AbortController()
    const ep = makeEndpoint({
      enableThinking: true,
      extraBodyJson: JSON.stringify({ top_p: 0.8, model: 'evil', stream: true }),
    })
    const res = await testEndpointConnection(ep, 'secret-key', ac.signal)
    expect(res.ok).toBe(true)
    const [payload, reqOpts] = mockCreate.mock.calls[0] ?? []
    expect(payload).toMatchObject({
      model: 'qwen-vl-thinking',
      max_tokens: 1,
      enable_thinking: true,
      top_p: 0.8,
    })
    expect(payload).not.toHaveProperty('stream')
    expect(reqOpts).toEqual({ signal: ac.signal })
  })

  it('uses generous dynamic max_tokens budget in summarizeRule instead of hardcoded 120', async () => {
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: '1. "颜色描述要具体"' } }],
    })

    const rule = await summarizeRule({
      endpoint: makeEndpoint({ enableThinking: true }),
      instruction: '颜色别写太笼统',
      existingPrompt: '客观描述画面',
    })
    expect(rule).toBe('颜色描述要具体')
    const [payload] = mockCreate.mock.calls[0] ?? []
    expect(payload.max_tokens).toBeGreaterThanOrEqual(2048)
    expect(payload.enable_thinking).toBe(true)

    // Thinking enabled via extraBody (without the dedicated toggle) also deserves the larger budget
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: '颜色要具体' } }] })
    await summarizeRule({
      endpoint: makeEndpoint({
        extraBodyJson: JSON.stringify({ chat_template_kwargs: { enable_thinking: true } }),
      }),
      instruction: '颜色别写太笼统',
      existingPrompt: '客观描述画面',
    })
    const [extraPayload] = mockCreate.mock.calls[1] ?? []
    expect(extraPayload.max_tokens).toBeGreaterThanOrEqual(2048)
  })

  it('migrates legacy v2 SQLite tables idempotently and persists endpoint/session thinking fields', () => {
    const dbPath = path.join(tmpData, 'data.db')
    const raw = new Database(dbPath)
    raw.exec(`
      CREATE TABLE endpoints (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        concurrency INTEGER NOT NULL DEFAULT 4,
        timeout_sec INTEGER NOT NULL DEFAULT 60,
        max_tokens INTEGER,
        temperature REAL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE session_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        image_rel_path TEXT,
        model_used TEXT,
        duration_ms INTEGER,
        suggested_rule TEXT,
        rule_applied INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `)
    ensureSchemaMigrations(raw)
    ensureSchemaMigrations(raw) // idempotent second run
    raw.close()

    const ctx = createCoreContext(tmpData)
    try {
      const ep = ctx.endpoints.create({
        name: 'Thinking EP',
        baseUrl: 'http://127.0.0.1:9999/v1',
        model: 'qwen-thinking',
        enableThinking: true,
        extraBody: { top_p: 0.9 },
      })
      expect(ep.enableThinking).toBe(true)
      expect(ep.extraBody).toEqual({ top_p: 0.9 })

      const ses = ctx.sessions.create('detailed-caption')
      const msg = ctx.sessions.appendMessage({
        sessionId: ses.id,
        role: 'assistant',
        content: '最终描述',
        reasoning: '推理过程',
        reasoningMs: 321,
      })
      expect(msg.reasoning).toBe('推理过程')
      expect(msg.reasoningMs).toBe(321)
    } finally {
      ctx.close()
    }
  })
})
