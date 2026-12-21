import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { unzipSync } from 'fflate'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type BatchRunEvent,
  BatchRunner,
  type CoreContext,
  DEFAULT_EVAL_DIMENSIONS,
  EvalService,
  LabelImageError,
  batchItems,
  batches,
  computeWeightedScore,
  createCoreContext,
  exportDataset,
  getOrCreateThumbnail,
  isItemLowScore,
  recoverInterruptedRuns,
  scanImageFiles,
  syncBatchItems,
} from '../src/index.js'

async function writeSamplePng(filePath: string, r: number, g: number, b: number): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r, g, b } },
  })
    .png()
    .toFile(filePath)
}

describe('core pipeline (scanner, thumbs, runner, 3-point eval, exporter)', () => {
  let tmpData: string
  let tmpImages: string
  let ctx: CoreContext

  beforeEach(async () => {
    tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-pipe-data-'))
    tmpImages = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-pipe-imgs-'))
    ctx = createCoreContext(tmpData)

    await writeSamplePng(path.join(tmpImages, 'a', '01.png'), 200, 80, 80)
    await writeSamplePng(path.join(tmpImages, 'b', '01.png'), 80, 200, 80)
    await writeSamplePng(path.join(tmpImages, '02.png'), 80, 80, 200)
    // Ignored hidden file and non-image file
    fs.writeFileSync(path.join(tmpImages, '.hidden.png'), 'ignore')
    fs.writeFileSync(path.join(tmpImages, 'notes.txt'), 'ignore')
  })

  afterEach(() => {
    ctx.close()
    fs.rmSync(tmpData, { recursive: true, force: true })
    fs.rmSync(tmpImages, { recursive: true, force: true })
  })

  it('scans images read-only, tracks missing/restored files, and caches WebP thumbnails', async () => {
    const found = scanImageFiles(tmpImages)
    expect(found).toEqual(['02.png', 'a/01.png', 'b/01.png'])

    const ws = ctx.workspaces.createWorkspace({ name: '夜景测试', rootPath: tmpImages })
    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '批次A',
      strategyId: 'detailed-caption',
    })
    expect(batch.stats.total).toBe(3)
    expect(batch.stats.queued).toBe(3)

    // Thumbnail cache generation & cache hit
    const abs02 = path.join(tmpImages, '02.png')
    const thumb1 = await getOrCreateThumbnail(ctx.paths, abs02)
    const thumb2 = await getOrCreateThumbnail(ctx.paths, abs02)
    expect(thumb1).toBe(thumb2)
    expect(thumb1.endsWith('.webp')).toBe(true)
    expect(fs.existsSync(thumb1)).toBe(true)

    // Remove one file on disk -> marked missing, then restore -> queued again
    fs.unlinkSync(abs02)
    const syncMissing = syncBatchItems(ctx.db, batch.id)
    expect(syncMissing.missing).toBe(1)

    await writeSamplePng(abs02, 80, 80, 200)
    const syncRestored = syncBatchItems(ctx.db, batch.id)
    expect(syncRestored.restored).toBe(1)
  })

  it('runs concurrent batch labeling, redacts errors, and recovers interrupted runs', async () => {
    const ep = ctx.endpoints.create({
      name: 'Mock',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'mock-vl',
      apiKey: 'sk-secret-abc-999',
      concurrency: 2,
    })
    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '并发测试',
      strategyId: 'detailed-caption',
    })

    const runner = new BatchRunner({
      db: ctx.db,
      endpoints: ctx.endpoints,
      secrets: ctx.secrets,
      strategies: ctx.strategies,
      skills: ctx.skills,
      labelImageFn: async ({ absImagePath }) => {
        if (absImagePath.endsWith('02.png')) {
          throw new Error('Upstream failed with sk-secret-abc-999')
        }
        return {
          caption: `caption for ${path.basename(absImagePath)}`,
          durationMs: 42,
          promptTokens: 100,
          completionTokens: 20,
          model: ep.model,
        }
      },
    })

    const events: string[] = []
    const unsub = runner.subscribe(batch.id, (e) => events.push(e.type))
    await runner.startBatch(batch.id)
    unsub()

    const updated = ctx.workspaces.getBatch(batch.id)
    if (!updated) throw new Error('expected batch')
    expect(updated.stats.done).toBe(2)
    expect(updated.stats.failed).toBe(1)
    expect(events).toContain('batch_started')
    expect(events).toContain('batch_completed')

    const failedItem = ctx.workspaces.listBatchItems(batch.id).find((i) => i.status === 'failed')
    if (!failedItem) throw new Error('expected failed item')
    expect(failedItem?.error).toContain('[REDACTED]')
    expect(failedItem?.error).not.toContain('sk-secret-abc-999')

    // Simulate crash recovery for stuck 'running' records
    ctx.db
      .update(batchItems)
      .set({ status: 'running' })
      .where(eq(batchItems.id, failedItem.id))
      .run()
    ctx.db.update(batches).set({ status: 'running' }).where(eq(batches.id, batch.id)).run()
    recoverInterruptedRuns(ctx.db)

    expect(ctx.workspaces.getBatch(batch.id)?.status).toBe('paused')
    const recovered = ctx.workspaces.listBatchItems(batch.id).find((i) => i.id === failedItem.id)
    expect(recovered?.status).toBe('queued')
  })

  it('scores with 3-point scale, flags 1-point hard fails, and exports LoRA zip with adopted overrides', async () => {
    // Pure math checks for 3-point scale + 1-point hard-fail triage
    const highWithHallucination = computeWeightedScore(DEFAULT_EVAL_DIMENSIONS, {
      accuracy: 1,
      completeness: 3,
      conciseness: 3,
      style: 3,
    })
    expect(highWithHallucination.weightedScore).toBeGreaterThan(2.0)
    expect(highWithHallucination.hasOnePoint).toBe(true)
    expect(isItemLowScore([highWithHallucination], 2.0, true)).toBe(true)
    expect(isItemLowScore([highWithHallucination], 2.0, false)).toBe(false)

    // Set up workspace + 2 batches
    const ep = ctx.endpoints.create({
      name: 'Judge',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'mock-judge',
    })
    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const b1 = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '策略A',
      strategyId: 'detailed-caption',
    })
    const b2 = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '策略B',
      strategyId: 'booru-tags',
    })

    for (const item of ctx.workspaces.listBatchItems(b1.id)) {
      ctx.workspaces.updateItemCaption(b1.id, item.id, `A:${item.relPath}`)
    }
    for (const item of ctx.workspaces.listBatchItems(b2.id)) {
      ctx.workspaces.updateItemCaption(b2.id, item.id, `B:${item.relPath}`)
    }

    const evalSvc = new EvalService(ctx.db, ctx.endpoints, ctx.secrets, async ({ caption }) => {
      if (caption === 'A:a/01.png') {
        return {
          dimScores: { accuracy: 1, completeness: 2, conciseness: 3, style: 3 },
          comment: '画面外臆测',
          model: ep.model,
        }
      }
      return {
        dimScores: { accuracy: 3, completeness: 3, conciseness: 3, style: 3 },
        comment: '描述准确完整',
        model: ep.model,
      }
    })

    const runRes = await evalSvc.runEvaluation(ws.id)
    expect(runRes.scored).toBe(6)
    expect(runRes.failed).toBe(0)

    const summary = evalSvc.getSummary(ws.id)
    expect(summary.totalItems).toBe(3)
    expect(summary.lowScoreCount).toBe(1)
    expect(summary.pendingReviewCount).toBe(1)
    expect(summary.bestBatchId).toBe(b2.id)

    // Adopt batch B for a/01.png and mark reviewed
    evalSvc.upsertReview(ws.id, 'a/01.png', {
      reviewed: true,
      adoptedBatchId: b2.id,
      note: 'A版有幻觉，采用B版',
    })
    const afterReview = evalSvc.getSummary(ws.id)
    expect(afterReview.pendingReviewCount).toBe(0)
    expect(afterReview.adoptedCount).toBe(1)

    const csv = evalSvc.exportReportCsv(ws.id)
    expect(csv).toContain('a/01.png')
    expect(csv).toContain('A版有幻觉，采用B版')

    // Export batch A as ZIP with adopted overrides enabled + collision disambiguation (a/01.png & b/01.png)
    const zipPath = path.join(tmpData, 'export.zip')
    const exp = exportDataset(ctx.db, {
      batchId: b1.id,
      outputPath: zipPath,
      format: 'zip',
      useAdoptedVersions: true,
    })
    expect(exp.exportedCount).toBe(3)
    expect(exp.adoptedOverrideCount).toBe(1)

    const unzipped = unzipSync(new Uint8Array(fs.readFileSync(zipPath)))
    const names = Object.keys(unzipped).sort()
    // 02.png, 01.png (from a/01.png), b__01.png (disambiguated from b/01.png) + their .txt files
    expect(names).toHaveLength(6)
    const capForA01 = new TextDecoder().decode(unzipped['01.txt'])
    expect(capForA01).toBe('B:a/01.png')
  })

  it('streams item_delta events, tracks activeStreams, persists reasoning on done/failed, and clears on requeue/recovery', async () => {
    const ep = ctx.endpoints.create({
      name: 'Streaming Mock',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'mock-thinking-vl',
      concurrency: 1,
    })
    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '流式思考测试',
      strategyId: 'detailed-caption',
    })

    let observedActiveCount = 0
    const runner = new BatchRunner({
      db: ctx.db,
      endpoints: ctx.endpoints,
      secrets: ctx.secrets,
      strategies: ctx.strategies,
      skills: ctx.skills,
      deltaThrottleMs: 0,
      labelImageFn: async ({ absImagePath, onDelta }) => {
        onDelta?.({ kind: 'reasoning', text: '观察主体，' })
        onDelta?.({ kind: 'reasoning', text: '分析光线。' })
        observedActiveCount = Math.max(
          observedActiveCount,
          runner.getActiveStreams(batch.id).length,
        )
        if (absImagePath.endsWith('02.png')) {
          throw new LabelImageError('模型输出被 max_tokens 截断', '观察主体，分析光线。', 180)
        }
        onDelta?.({ kind: 'content', text: '清晰的主体描述。' })
        return {
          caption: '清晰的主体描述。',
          reasoning: '观察主体，分析光线。',
          reasoningMs: 120,
          durationMs: 250,
          promptTokens: 50,
          completionTokens: 25,
          model: ep.model,
        }
      },
    })

    const events: BatchRunEvent[] = []
    const unsub = runner.subscribe(batch.id, (e) => events.push(e))
    await runner.startBatch(batch.id)
    unsub()

    expect(observedActiveCount).toBe(1)
    expect(runner.getActiveStreams(batch.id)).toEqual([])
    expect(
      events.some((e) => e.type === 'item_delta' && e.reasoningDelta?.includes('观察主体')),
    ).toBe(true)
    expect(
      events.some((e) => e.type === 'item_delta' && e.captionDelta?.includes('清晰的主体描述')),
    ).toBe(true)

    // Ensure no item_delta ever arrives after item_done for the same item
    const doneIndices = new Map<string, number>()
    events.forEach((evt, idx) => {
      if (evt.type === 'item_done') doneIndices.set(evt.itemId, idx)
      if (evt.type === 'item_delta') {
        const doneAt = doneIndices.get(evt.itemId)
        expect(doneAt).toBeUndefined()
      }
    })

    const allItems = ctx.workspaces.listBatchItems(batch.id)
    const doneItem = allItems.find((i) => i.status === 'done')
    const failedItem = allItems.find((i) => i.status === 'failed')
    expect(doneItem?.reasoning).toBe('观察主体，分析光线。')
    expect(doneItem?.reasoningMs).toBe(120)
    expect(failedItem?.reasoning).toBe('观察主体，分析光线。')
    expect(failedItem?.reasoningMs).toBe(180)

    // Requeue clears persisted reasoning
    if (!doneItem || !failedItem) throw new Error('expected done & failed items')
    const requeued = ctx.workspaces.requeueItem(batch.id, doneItem.id)
    expect(requeued.reasoning).toBeNull()
    expect(requeued.reasoningMs).toBeNull()

    // Crash recovery clears reasoning on stuck running items
    ctx.db
      .update(batchItems)
      .set({ status: 'running', reasoning: '残留思考', reasoningMs: 99 })
      .where(eq(batchItems.id, failedItem.id))
      .run()
    recoverInterruptedRuns(ctx.db)
    const recovered = ctx.workspaces.listBatchItems(batch.id).find((i) => i.id === failedItem.id)
    expect(recovered?.status).toBe('queued')
    expect(recovered?.reasoning).toBeNull()
    expect(recovered?.reasoningMs).toBeNull()
  })

  it('reverts item to queued without emitting item_done when paused mid-stream', async () => {
    const ep = ctx.endpoints.create({
      name: 'Pause Mid-Stream Mock',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'mock-thinking-vl',
      concurrency: 1,
    })
    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: '中途暂停测试',
      strategyId: 'detailed-caption',
    })

    const runner = new BatchRunner({
      db: ctx.db,
      endpoints: ctx.endpoints,
      secrets: ctx.secrets,
      strategies: ctx.strategies,
      skills: ctx.skills,
      deltaThrottleMs: 0,
      labelImageFn: async ({ onDelta }) => {
        onDelta?.({ kind: 'reasoning', text: '思考片段' })
        onDelta?.({ kind: 'content', text: '半截描述1 ' })
        runner.pauseBatch(batch.id)
        // Simulate silent resolution after abort
        return {
          caption: '半截描述1',
          reasoning: '思考片段',
          reasoningMs: 10,
          durationMs: 20,
          promptTokens: null,
          completionTokens: null,
          model: ep.model,
        }
      },
    })

    const events: BatchRunEvent[] = []
    const unsub = runner.subscribe(batch.id, (e) => events.push(e))
    await runner.startBatch(batch.id)
    unsub()

    expect(events.some((e) => e.type === 'item_started')).toBe(true)
    expect(events.some((e) => e.type === 'batch_paused')).toBe(true)
    expect(events.some((e) => e.type === 'item_done')).toBe(false)
    expect(runner.getActiveStreams(batch.id)).toEqual([])

    const items = ctx.workspaces.listBatchItems(batch.id)
    expect(items.every((i) => i.status === 'queued')).toBe(true)
    expect(items.every((i) => i.caption === '')).toBe(true)
    expect(items.every((i) => i.reasoning === null)).toBe(true)
    expect(items.every((i) => i.reasoningMs === null)).toBe(true)
  })
})
