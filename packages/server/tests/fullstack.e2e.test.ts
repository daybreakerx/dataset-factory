import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { type RunningServer, startServer } from '../src/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webDistDir = path.resolve(__dirname, '../../web/dist')

// Minimal valid 1x1 red PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

interface MockLlmServer {
  baseUrl: string
  close: () => Promise<void>
}

function startMockOpenAIServer(): Promise<MockLlmServer> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url?.endsWith('/chat/completions')) {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          const body = JSON.parse(raw) as {
            stream?: boolean
            messages?: Array<{ role: string; content: unknown }>
          }
          const promptText = JSON.stringify(body.messages ?? [])
          const isEval =
            promptText.includes('dimScores') ||
            promptText.includes('评分维度') ||
            promptText.includes('1/2/3')

          let replyContent: string
          if (isEval) {
            // Return 3-point JSON score; deliberately give 1 point on '02.png' to test 1-point hard-fail triage
            const isSecond = promptText.includes('模糊低质')
            replyContent = JSON.stringify({
              scores: isSecond
                ? { accuracy: 1, completeness: 2, formatting: 3 }
                : { accuracy: 3, completeness: 3, formatting: 3 },
              comment: isSecond ? '存在主体遗漏，触发 1 分硬标复查' : '描述完整准确',
            })
          } else {
            replyContent = promptText.includes('试跑')
              ? '这是一张红色像素测试样图。\n\n[SUGGESTED_RULE]\n保持客观描述主体与色彩。\n[/SUGGESTED_RULE]'
              : '红色纯色测试图像，构图简洁。'
          }

          if (body.stream) {
            res.writeHead(200, { 'Content-Type': 'text/event-stream' })
            const chunk = {
              id: 'chatcmpl-mock',
              object: 'chat.completion.chunk',
              choices: [{ index: 0, delta: { content: replyContent }, finish_reason: null }],
            }
            const doneChunk = {
              id: 'chatcmpl-mock',
              object: 'chat.completion.chunk',
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            }
            res.write(`data: ${JSON.stringify(chunk)}\n\n`)
            res.write(`data: ${JSON.stringify(doneChunk)}\n\n`)
            res.write('data: [DONE]\n\n')
            res.end()
            return
          }

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              id: 'chatcmpl-mock',
              object: 'chat.completion',
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: replyContent },
                  finish_reason: 'stop',
                },
              ],
            }),
          )
        })
        return
      }
      res.writeHead(404)
      res.end()
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        close: () =>
          new Promise<void>((res, rej) => server.close((err) => (err ? rej(err) : res()))),
      })
    })
  })
}

describe('Dataset Factory v2 Full-Stack E2E (HTTP + SSE + SQLite + Web Static + 3-Point Eval)', () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      if (fn) await fn()
    }
  })

  it('completes the full settings -> strategy -> labeling -> 3-point eval -> export workflow', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-fullstack-e2e-'))
    const dataDir = path.join(tmpRoot, 'data')
    const mediaDir = path.join(tmpRoot, 'media')
    fs.mkdirSync(mediaDir, { recursive: true })
    fs.writeFileSync(path.join(mediaDir, '01.png'), TINY_PNG)
    fs.writeFileSync(path.join(mediaDir, '02.png'), TINY_PNG)

    const mockLlm = await startMockOpenAIServer()
    cleanups.push(mockLlm.close)

    const staticDir = fs.existsSync(webDistDir) ? webDistDir : undefined
    const running: RunningServer = await startServer({
      dataDir,
      host: '127.0.0.1',
      port: 0,
      staticDir,
    })
    cleanups.push(async () => {
      await running.close()
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    })

    const base = running.url

    // 1. Static web SPA serving (when built)
    if (staticDir) {
      const htmlRes = await fetch(`${base}/`)
      expect(htmlRes.status).toBe(200)
      const html = await htmlRes.text()
      expect(html).toContain('<div id="root"></div>')
    }

    // 2. Create OpenAI-compatible endpoint pointing to local mock LLM
    const epRes = await fetch(`${base}/api/endpoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Local Mock Vision',
        baseUrl: mockLlm.baseUrl,
        model: 'mock-vl-3b',
        apiKey: 'sk-test-secret-never-leaked',
        isDefault: true,
        concurrency: 2,
        timeoutSec: 30,
      }),
    })
    expect(epRes.status).toBe(201)
    const ep = (await epRes.json()) as { id: string; hasApiKey: boolean; apiKey?: string }
    expect(ep.hasApiKey).toBe(true)
    expect(ep.apiKey).toBeUndefined()

    // 3. Create strategy & register read-only local workspace
    const stratRes = await fetch(`${base}/api/strategies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'E2E 详细描述',
        description: '端到端测试策略',
        endpointId: ep.id,
        skillIds: [],
        body: '请客观描述图像内容。',
      }),
    })
    expect(stratRes.status).toBe(201)
    const strat = (await stratRes.json()) as { id: string }

    const wsRes = await fetch(`${base}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '测试图集', rootPath: mediaDir }),
    })
    expect(wsRes.status).toBe(201)
    const ws = (await wsRes.json()) as { id: string }

    // 4. Create batch and run labeling
    const batchRes = await fetch(`${base}/api/workspaces/${ws.id}/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '批次 A', tag: 'A', strategyId: strat.id }),
    })
    expect(batchRes.status).toBe(201)
    const batch = (await batchRes.json()) as { id: string }

    const startRes = await fetch(`${base}/api/batches/${batch.id}/start`, { method: 'POST' })
    expect(startRes.status).toBe(200)

    // Poll until batch completes (mock LLM responds in <50ms)
    let items: Array<{ id: string; relPath: string; status: string; caption: string }> = []
    for (let i = 0; i < 120; i++) {
      const itemsRes = await fetch(`${base}/api/batches/${batch.id}/items`)
      const payload = (await itemsRes.json()) as {
        batch: { stats: { done: number; total: number } }
        items: typeof items
      }
      items = payload.items
      if (payload.batch.stats.done === 2) break
      await new Promise((r) => setTimeout(r, 50))
    }
    expect(items).toHaveLength(2)
    expect(items.every((it) => it.status === 'done')).toBe(true)

    // 5. Manually edit 02.png caption to trigger 1-point hard-fail in eval
    const item2 = items.find((it) => it.relPath === '02.png')
    if (!item2) throw new Error('Expected 02.png item')
    const patchRes = await fetch(`${base}/api/batches/${batch.id}/items/${item2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caption: '模糊低质描述' }),
    })
    expect(patchRes.status).toBe(200)

    // 6. Export ZIP and verify paired image + .txt captions
    const zipRes = await fetch(`${base}/api/batches/${batch.id}/export.zip`)
    expect(zipRes.status).toBe(200)
    const zipBuf = new Uint8Array(await zipRes.arrayBuffer())
    const unzipped = unzipSync(zipBuf)
    expect(Object.keys(unzipped).sort()).toEqual(['01.png', '01.txt', '02.png', '02.txt'])
    const txt2 = unzipped['02.txt']
    if (!txt2) throw new Error('Expected 02.txt in zip')
    expect(Buffer.from(txt2).toString('utf8')).toBe('模糊低质描述')

    // 7. Run 3-point evaluation & verify 1-point hard-fail triage
    const cfgRes = await fetch(`${base}/api/workspaces/${ws.id}/eval/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpointId: ep.id,
        batchIds: [batch.id],
        lowScoreThreshold: 2.0,
        flagAnyOnePoint: true,
        dimensions: [
          {
            id: 'accuracy',
            name: '内容准确',
            weight: 1,
            enabled: true,
            rubric1: '幻觉或遗漏',
            rubric2: '小瑕疵',
            rubric3: '准确',
          },
          {
            id: 'completeness',
            name: '细节完整',
            weight: 1,
            enabled: true,
            rubric1: '过简',
            rubric2: '一般',
            rubric3: '完整',
          },
          {
            id: 'formatting',
            name: '格式规范',
            weight: 1,
            enabled: true,
            rubric1: '错乱',
            rubric2: '基本规范',
            rubric3: '严格规范',
          },
        ],
      }),
    })
    expect(cfgRes.status).toBe(200)

    const evalRunRes = await fetch(`${base}/api/workspaces/${ws.id}/eval/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rescoreAll: false }),
    })
    expect(evalRunRes.status).toBe(200)

    const evalRes = await fetch(`${base}/api/workspaces/${ws.id}/eval`)
    expect(evalRes.status).toBe(200)
    const evalSummary = (await evalRes.json()) as {
      scoredItems: number
      lowScoreCount: number
      items: Array<{ relPath: string; isLowScore: boolean }>
    }
    expect(evalSummary.scoredItems).toBe(2)
    // 02.png has (1+2+3)/3 = 2.0 (not < 2.0), yet flagAnyOnePoint=true flags it as lowScore!
    expect(evalSummary.lowScoreCount).toBe(1)
    expect(evalSummary.items.find((i) => i.relPath === '02.png')?.isLowScore).toBe(true)

    // 8. Save human review & export CSV
    const reviewRes = await fetch(`${base}/api/workspaces/${ws.id}/eval/reviews`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        relPath: '02.png',
        reviewed: true,
        adoptedBatchId: batch.id,
        note: '人工已核验',
      }),
    })
    expect(reviewRes.status).toBe(200)

    const csvRes = await fetch(`${base}/api/workspaces/${ws.id}/eval/report.csv`)
    expect(csvRes.status).toBe(200)
    const csvText = await csvRes.text()
    expect(csvText).toContain('02.png')
    expect(csvText).toContain('人工已核验')

    // 9. Verify original media folder remained strictly read-only (no .txt or cache files created inside)
    expect(fs.readdirSync(mediaDir).sort()).toEqual(['01.png', '02.png'])
  })
})
