import { and, asc, eq } from 'drizzle-orm'
import type { CoreDb } from './db/index.js'
import { batchItems, batches, workspaces } from './db/schema.js'
import type { EndpointStore } from './endpoints.js'
import { LabelImageError, buildSystemPrompt, labelImage } from './llm.js'
import { resolveSafeWorkspaceFile, syncBatchItems } from './scanner.js'
import { type SecretsStore, redactSecrets } from './secrets.js'
import type { SkillStore } from './skills.js'
import type { StrategyStore } from './strategies.js'

const DEFAULT_DELTA_THROTTLE_MS = 75
const MAX_ACTIVE_STREAM_CHARS = 65536

export interface ActiveStreamSnapshot {
  itemId: string
  relPath: string
  reasoning: string
  caption: string
}

export type BatchRunEvent =
  | { type: 'batch_started'; batchId: string }
  | { type: 'item_started'; batchId: string; itemId: string; relPath: string }
  | {
      type: 'item_delta'
      batchId: string
      itemId: string
      relPath: string
      reasoningDelta?: string
      captionDelta?: string
    }
  | {
      type: 'item_done'
      batchId: string
      itemId: string
      relPath: string
      caption: string
      reasoning: string | null
      reasoningMs: number | null
      modelUsed: string
      durationMs: number
    }
  | {
      type: 'item_failed'
      batchId: string
      itemId: string
      relPath: string
      error: string
      reasoning: string | null
      reasoningMs: number | null
    }
  | { type: 'batch_paused'; batchId: string }
  | { type: 'batch_completed'; batchId: string }

export type BatchEventListener = (event: BatchRunEvent) => void

export interface BatchRunnerDeps {
  db: CoreDb
  endpoints: EndpointStore
  secrets: SecretsStore
  strategies: StrategyStore
  skills: SkillStore
  labelImageFn?: typeof labelImage
  deltaThrottleMs?: number
}

function appendCapped(current: string, chunk: string): string {
  if (current.length >= MAX_ACTIVE_STREAM_CHARS) return current
  const remaining = MAX_ACTIVE_STREAM_CHARS - current.length
  return current + (chunk.length > remaining ? chunk.slice(0, remaining) : chunk)
}

export class BatchRunner {
  private readonly activeControllers = new Map<string, AbortController>()
  private readonly activePromises = new Map<string, Promise<void>>()
  private readonly listeners = new Map<string, Set<BatchEventListener>>()
  private readonly activeStreams = new Map<string, Map<string, ActiveStreamSnapshot>>()

  constructor(private readonly deps: BatchRunnerDeps) {}

  isRunning(batchId: string): boolean {
    return this.activeControllers.has(batchId)
  }

  getActiveStreams(batchId: string): ActiveStreamSnapshot[] {
    const map = this.activeStreams.get(batchId)
    if (!map || map.size === 0) return []
    return Array.from(map.values(), (s) => ({ ...s }))
  }

  subscribe(batchId: string, listener: BatchEventListener): () => void {
    let set = this.listeners.get(batchId)
    if (!set) {
      set = new Set()
      this.listeners.set(batchId, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
      if (set?.size === 0) this.listeners.delete(batchId)
    }
  }

  private emit(event: BatchRunEvent): void {
    const set = this.listeners.get(event.batchId)
    if (!set) return
    for (const listener of set) {
      try {
        listener(event)
      } catch {
        // Ignore subscriber errors so runner never crashes
      }
    }
  }

  private setActiveStream(batchId: string, snapshot: ActiveStreamSnapshot): void {
    let map = this.activeStreams.get(batchId)
    if (!map) {
      map = new Map()
      this.activeStreams.set(batchId, map)
    }
    map.set(snapshot.itemId, snapshot)
  }

  private deleteActiveStream(batchId: string, itemId: string): void {
    const map = this.activeStreams.get(batchId)
    if (!map) return
    map.delete(itemId)
    if (map.size === 0) {
      this.activeStreams.delete(batchId)
    }
  }

  startBatch(batchId: string): Promise<void> {
    const existing = this.activePromises.get(batchId)
    if (existing) return existing

    const controller = new AbortController()
    this.activeControllers.set(batchId, controller)
    const promise = this.executeBatch(batchId, controller.signal).finally(() => {
      this.activeControllers.delete(batchId)
      this.activePromises.delete(batchId)
      this.activeStreams.delete(batchId)
    })
    this.activePromises.set(batchId, promise)
    return promise
  }

  pauseBatch(batchId: string): boolean {
    const controller = this.activeControllers.get(batchId)
    if (!controller) return false
    controller.abort()
    return true
  }

  private async executeBatch(batchId: string, signal: AbortSignal): Promise<void> {
    const { db, endpoints, secrets, strategies, skills } = this.deps
    const labelFn = this.deps.labelImageFn ?? labelImage
    const throttleMs = this.deps.deltaThrottleMs ?? DEFAULT_DELTA_THROTTLE_MS

    const batch = db.select().from(batches).where(eq(batches.id, batchId)).get()
    if (!batch) throw new Error(`Batch not found: ${batchId}`)
    const workspace = db.select().from(workspaces).where(eq(workspaces.id, batch.workspaceId)).get()
    if (!workspace) throw new Error(`Workspace not found: ${batch.workspaceId}`)

    const strategy = strategies.get(batch.strategyId)
    if (!strategy) throw new Error(`Strategy not found: ${batch.strategyId}`)

    const endpoint =
      (strategy.endpointId ? endpoints.get(strategy.endpointId) : undefined) ??
      endpoints.getDefault()
    if (!endpoint) throw new Error('尚未配置可用的模型端点')

    const apiKey = secrets.get(endpoint.id)
    const allSecrets = secrets.listAllValues()
    const skillContext = skills.composeContext(strategy.skillIds)
    const systemPrompt = buildSystemPrompt(strategy.body, skillContext)

    syncBatchItems(db, batchId)

    db.update(batches)
      .set({ status: 'running', updatedAt: new Date().toISOString() })
      .where(eq(batches.id, batchId))
      .run()
    this.emit({ type: 'batch_started', batchId })

    const queuedItems = db
      .select()
      .from(batchItems)
      .where(and(eq(batchItems.batchId, batchId), eq(batchItems.status, 'queued')))
      .orderBy(asc(batchItems.relPath))
      .all()

    const concurrency = Math.max(1, endpoint.concurrency)
    let cursor = 0

    const worker = async (): Promise<void> => {
      while (!signal.aborted) {
        const idx = cursor++
        const item = queuedItems[idx]
        if (!item) return

        const itemStartedMs = Date.now()
        const startedAt = new Date(itemStartedMs).toISOString()
        db.update(batchItems)
          .set({
            status: 'running',
            error: '',
            reasoning: null,
            reasoningMs: null,
            updatedAt: startedAt,
          })
          .where(eq(batchItems.id, item.id))
          .run()

        const streamSnapshot: ActiveStreamSnapshot = {
          itemId: item.id,
          relPath: item.relPath,
          reasoning: '',
          caption: '',
        }
        this.setActiveStream(batchId, streamSnapshot)
        this.emit({ type: 'item_started', batchId, itemId: item.id, relPath: item.relPath })

        let pendingReasoning = ''
        let pendingCaption = ''
        let partialReasoning = ''
        let partialReasoningMs: number | null = null
        let flushTimer: ReturnType<typeof setTimeout> | null = null

        const clearFlushTimer = () => {
          if (flushTimer !== null) {
            clearTimeout(flushTimer)
            flushTimer = null
          }
        }

        const flushPendingDeltas = () => {
          clearFlushTimer()
          if (!pendingReasoning && !pendingCaption) return
          const reasoningDelta = pendingReasoning || undefined
          const captionDelta = pendingCaption || undefined
          pendingReasoning = ''
          pendingCaption = ''
          this.emit({
            type: 'item_delta',
            batchId,
            itemId: item.id,
            relPath: item.relPath,
            ...(reasoningDelta ? { reasoningDelta } : {}),
            ...(captionDelta ? { captionDelta } : {}),
          })
        }

        try {
          const absImagePath = resolveSafeWorkspaceFile(workspace.rootPath, item.relPath)
          const result = await labelFn({
            endpoint,
            apiKey,
            systemPrompt,
            absImagePath,
            signal,
            onDelta: (delta) => {
              if (signal.aborted) return
              if (delta.kind === 'reasoning') {
                partialReasoning = appendCapped(partialReasoning, delta.text)
                streamSnapshot.reasoning = appendCapped(streamSnapshot.reasoning, delta.text)
                pendingReasoning += delta.text
              } else {
                if (partialReasoning && partialReasoningMs === null) {
                  partialReasoningMs = Date.now() - itemStartedMs
                }
                streamSnapshot.caption = appendCapped(streamSnapshot.caption, delta.text)
                pendingCaption += delta.text
              }

              if (throttleMs <= 0) {
                flushPendingDeltas()
              } else if (flushTimer === null) {
                flushTimer = setTimeout(flushPendingDeltas, throttleMs)
              }
            },
          })

          if (signal.aborted) {
            clearFlushTimer()
            this.deleteActiveStream(batchId, item.id)
            db.update(batchItems)
              .set({
                status: 'queued',
                error: '',
                reasoning: null,
                reasoningMs: null,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(batchItems.id, item.id))
              .run()
            return
          }

          flushPendingDeltas()
          this.deleteActiveStream(batchId, item.id)

          const reasoning = result.reasoning?.trim() || null
          const reasoningMs = reasoning ? (result.reasoningMs ?? partialReasoningMs ?? null) : null

          db.update(batchItems)
            .set({
              status: 'done',
              caption: result.caption,
              reasoning,
              reasoningMs,
              error: '',
              durationMs: result.durationMs,
              promptTokens: result.promptTokens,
              completionTokens: result.completionTokens,
              modelUsed: result.model,
              strategyName: strategy.name,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(batchItems.id, item.id))
            .run()

          this.emit({
            type: 'item_done',
            batchId,
            itemId: item.id,
            relPath: item.relPath,
            caption: result.caption,
            reasoning,
            reasoningMs,
            modelUsed: result.model,
            durationMs: result.durationMs,
          })
        } catch (err) {
          clearFlushTimer()

          if (signal.aborted) {
            this.deleteActiveStream(batchId, item.id)
            db.update(batchItems)
              .set({
                status: 'queued',
                error: '',
                reasoning: null,
                reasoningMs: null,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(batchItems.id, item.id))
              .run()
            return
          }

          flushPendingDeltas()
          this.deleteActiveStream(batchId, item.id)

          const rawMsg = err instanceof Error ? err.message : String(err)
          const safeError = redactSecrets(rawMsg, allSecrets)
          const failedReasoning =
            (err instanceof LabelImageError ? err.reasoning?.trim() : null) ||
            partialReasoning.trim() ||
            null
          const failedReasoningMs = failedReasoning
            ? ((err instanceof LabelImageError ? err.reasoningMs : null) ??
              partialReasoningMs ??
              Date.now() - itemStartedMs)
            : null

          db.update(batchItems)
            .set({
              status: 'failed',
              error: safeError,
              reasoning: failedReasoning,
              reasoningMs: failedReasoningMs,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(batchItems.id, item.id))
            .run()
          this.emit({
            type: 'item_failed',
            batchId,
            itemId: item.id,
            relPath: item.relPath,
            error: safeError,
            reasoning: failedReasoning,
            reasoningMs: failedReasoningMs,
          })
        } finally {
          clearFlushTimer()
          this.deleteActiveStream(batchId, item.id)
        }
      }
    }

    const workerCount = Math.min(concurrency, Math.max(1, queuedItems.length))
    await Promise.all(Array.from({ length: workerCount }, () => worker()))

    const finalNow = new Date().toISOString()
    if (signal.aborted) {
      db.update(batches)
        .set({ status: 'paused', updatedAt: finalNow })
        .where(eq(batches.id, batchId))
        .run()
      this.emit({ type: 'batch_paused', batchId })
    } else {
      const remaining = db
        .select()
        .from(batchItems)
        .where(and(eq(batchItems.batchId, batchId), eq(batchItems.status, 'queued')))
        .all()
      const nextStatus = remaining.length > 0 ? 'paused' : 'completed'
      db.update(batches)
        .set({ status: nextStatus, updatedAt: finalNow })
        .where(eq(batches.id, batchId))
        .run()
      this.emit(
        nextStatus === 'completed'
          ? { type: 'batch_completed', batchId }
          : { type: 'batch_paused', batchId },
      )
    }
  }
}
