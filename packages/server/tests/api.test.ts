import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type CoreContext, createCoreContext } from '@dataset-factory/core'
import { unzipSync } from 'fflate'
import { hc } from 'hono/client'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type AppType, createApp } from '../src/index.js'

describe('Hono server HTTP/SSE API & RPC contract', () => {
  let tmpData: string
  let tmpImages: string
  let ctx: CoreContext

  beforeEach(async () => {
    tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-srv-data-'))
    tmpImages = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-srv-imgs-'))
    ctx = createCoreContext(tmpData)

    await sharp({
      create: { width: 80, height: 60, channels: 3, background: { r: 120, g: 110, b: 255 } },
    })
      .png()
      .toFile(path.join(tmpImages, 'night_01.png'))
  })

  afterEach(() => {
    ctx.close()
    fs.rmSync(tmpData, { recursive: true, force: true })
    fs.rmSync(tmpImages, { recursive: true, force: true })
  })

  function buildApp() {
    return createApp(ctx, {
      deps: {
        testEndpointFn: async () => ({ ok: true, latencyMs: 12 }),
        summarizeRuleFn: async ({ instruction }) => `重点描述${instruction.slice(0, 12)}`,
        streamTrialChatFn: async function* ({ endpoint, signal }) {
          expect(signal).toBeInstanceOf(AbortSignal)
          yield { kind: 'reasoning' as const, text: '先识别夜景主光源。' }
          yield { kind: 'content' as const, text: '夜色中的街道，' }
          yield { kind: 'content' as const, text: '霓虹灯倒映在湿润路面。' }
          return {
            fullText: '夜色中的街道，霓虹灯倒映在湿润路面。',
            reasoning: '先识别夜景主光源。',
            durationMs: 35,
            reasoningMs: 12,
            model: endpoint.model,
            finishReason: 'stop',
          }
        },
      },
    })
  }

  it('supports endpoints, strategies, skills, and Hono RPC client without leaking API keys', async () => {
    const app = buildApp()
    const client = hc<AppType>('http://localhost/api', {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => app.request(input, init),
    })

    const healthRes = await client.health.$get()
    expect(healthRes.status).toBe(200)
    const health = await healthRes.json()
    expect(health.ok).toBe(true)

    // Create endpoint with secret
    const createEpRes = await client.endpoints.$post({
      json: {
        name: 'SiliconFlow',
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'Qwen3.5-4B',
        apiKey: 'sk-do-not-expose-me',
      },
    })
    expect(createEpRes.status).toBe(201)
    const ep = await createEpRes.json()
    expect(ep.hasApiKey).toBe(true)
    expect('apiKey' in ep).toBe(false)

    // Test connection
    const testRes = await client.endpoints[':id'].test.$post({ param: { id: ep.id } })
    expect(testRes.status).toBe(200)
    const testBody = await testRes.json()
    expect(testBody).toMatchObject({ ok: true })

    // Create skill & reference file, then rename & verify strategy reference updates
    const createSkillRes = await client.skills.$post({
      json: { id: 'night-guide', description: '夜景规范' },
    })
    expect(createSkillRes.status).toBe(201)

    const writeFileRes = await client.skills[':id'].file.$put({
      param: { id: 'night-guide' },
      json: { path: 'references/light.md', content: '# 光源\n霓虹主光' },
    })
    expect(writeFileRes.status).toBe(200)

    const stratRes = await client.strategies.$post({
      json: {
        name: '夜景策略',
        description: '测试',
        endpointId: ep.id,
        skillIds: ['night-guide'],
        body: '描述画面中的光源。',
      },
    })
    expect(stratRes.status).toBe(201)
    const strat = await stratRes.json()

    await client.skills[':id'].rename.$post({
      param: { id: 'night-guide' },
      json: { newId: 'night-lighting' },
    })

    const stratReload = await client.strategies[':id'].$get({ param: { id: strat.id } })
    const stratData = await stratReload.json()
    expect('skillIds' in stratData && stratData.skillIds).toEqual(['night-lighting'])
  })

  it('streams trial chat over SSE, summarizes rule, and applies it to strategy prompt', async () => {
    const app = buildApp()
    ctx.endpoints.create({
      name: 'Default',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'Qwen3.5-4B',
    })

    const sesRes = await app.request('/api/strategies/detailed-caption/session')
    expect(sesRes.status).toBe(200)
    const session = (await sesRes.json()) as { id: string }

    // First turn
    const chatRes1 = await app.request(`/api/sessions/${session.id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '试标这张图' }),
    })
    expect(chatRes1.status).toBe(200)
    const sseText1 = await chatRes1.text()
    expect(sseText1).toContain('event: reasoning')
    expect(sseText1).toContain('先识别夜景主光源。')
    expect(sseText1).toContain('event: delta')
    expect(sseText1).toContain('event: done')

    // Second turn (correction)
    const chatRes2 = await app.request(`/api/sessions/${session.id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '服装材质和颜色' }),
    })
    const sseText2 = await chatRes2.text()
    const doneMatch = sseText2.match(/event: done\ndata: (.+)\n/)
    expect(doneMatch).toBeTruthy()
    const doneMsg = JSON.parse(doneMatch?.[1] ?? '{}') as {
      id: string
      suggestedRule: string
      reasoning: string | null
      reasoningMs: number | null
    }
    expect(doneMsg.suggestedRule).toBe('服装材质和颜色')
    expect(doneMsg.reasoning).toBe('先识别夜景主光源。')
    expect(doneMsg.reasoningMs).toBe(12)

    // Summarize & apply rule
    const sumRes = await app.request(`/api/sessions/${session.id}/summarize-rule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction: '服装材质和颜色' }),
    })
    const { rule } = (await sumRes.json()) as { rule: string }
    expect(rule).toContain('重点描述')

    const applyRes = await app.request(
      `/api/sessions/${session.id}/messages/${doneMsg.id}/apply-rule`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rule }),
      },
    )
    expect(applyRes.status).toBe(200)
    const applied = (await applyRes.json()) as { strategy: { body: string } }
    expect(applied.strategy.body).toContain(rule)

    // Reject applying a message ID that does not belong to the session
    const badApplyRes = await app.request(
      `/api/sessions/${session.id}/messages/msg_wrong/apply-rule`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rule }),
      },
    )
    expect(badApplyRes.status).toBe(404)
  })

  it('serves workspace thumbnails, handles eval reviews, and downloads LoRA export zip', async () => {
    const app = buildApp()

    const wsRes = await app.request('/api/workspaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '夜景目录', rootPath: tmpImages }),
    })
    expect(wsRes.status).toBe(201)
    const ws = (await wsRes.json()) as { id: string }

    // Fetch cached WebP thumbnail
    const thumbRes = await app.request(`/api/workspaces/${ws.id}/media?path=night_01.png&thumb=1`)
    expect(thumbRes.status).toBe(200)
    expect(thumbRes.headers.get('content-type')).toBe('image/webp')

    // Create batch and caption item
    const batRes = await app.request(`/api/workspaces/${ws.id}/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '夜景批次', tag: 'night', strategyId: 'detailed-caption' }),
    })
    const batch = (await batRes.json()) as { id: string }
    const itemsRes = await app.request(`/api/batches/${batch.id}/items`)
    const { items } = (await itemsRes.json()) as { items: Array<{ id: string }> }
    const firstItem = items[0]
    if (!firstItem) throw new Error('expected scanned item')

    await app.request(`/api/batches/${batch.id}/items/${firstItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caption: '霓虹夜景街头人像' }),
    })

    // Save eval review & fetch CSV report
    const revRes = await app.request(`/api/workspaces/${ws.id}/eval/reviews`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath: 'night_01.png', reviewed: true, note: '通过' }),
    })
    expect(revRes.status).toBe(200)

    const csvRes = await app.request(`/api/workspaces/${ws.id}/eval/report.csv`)
    expect(csvRes.status).toBe(200)
    expect(await csvRes.text()).toContain('rel_path')

    // Download export.zip
    const zipRes = await app.request(`/api/batches/${batch.id}/export.zip`)
    expect(zipRes.status).toBe(200)
    const zipBuf = new Uint8Array(await zipRes.arrayBuffer())
    const files = unzipSync(zipBuf)
    expect(new TextDecoder().decode(files['night_01.txt'])).toBe('霓虹夜景街头人像')
  })

  it('blocks static SPA prefix-collision traversal, directory reads, and header injection', async () => {
    const staticRoot = path.join(tmpData, 'static-dist')
    const siblingSecret = path.join(tmpData, 'static-dist-secret')
    fs.mkdirSync(staticRoot, { recursive: true })
    fs.mkdirSync(siblingSecret, { recursive: true })
    fs.writeFileSync(path.join(staticRoot, 'index.html'), '<html>ok</html>')
    fs.writeFileSync(path.join(siblingSecret, 'leak.txt'), 'TOP_SECRET')

    const app = createApp(ctx, { staticDir: staticRoot })
    const travRes = await app.request('/../static-dist-secret/leak.txt')
    expect(await travRes.text()).not.toContain('TOP_SECRET')

    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const dirRes = await app.request(`/api/workspaces/${ws.id}/media?path=.`)
    expect(dirRes.status).toBe(404)

    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: 'Special',
      tag: 'bad"\r\nname',
      strategyId: 'detailed-caption',
    })
    const zipRes = await app.request(`/api/batches/${batch.id}/export.zip`)
    expect(zipRes.status).toBe(200)
    const cd = zipRes.headers.get('content-disposition') ?? ''
    expect(cd).not.toContain('\r')
    expect(cd).not.toContain('\n')
    expect(cd).toContain('filename="bad_name.zip"')
  })
})
