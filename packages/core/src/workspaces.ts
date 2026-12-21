import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import type { CoreDb } from './db/index.js'
import {
  type BatchItemRow,
  type BatchRow,
  type WorkspaceRow,
  batchItems,
  batches,
  workspaces,
} from './db/schema.js'
import { syncBatchItems } from './scanner.js'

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

export interface BatchWithStats extends BatchRow {
  stats: BatchStats
}

export function computeBatchStats(items: BatchItemRow[]): BatchStats {
  let done = 0
  let queued = 0
  let running = 0
  let failed = 0
  let missing = 0
  for (const item of items) {
    if (item.status === 'done') done++
    else if (item.status === 'queued') queued++
    else if (item.status === 'running') running++
    else if (item.status === 'failed') failed++
    else if (item.status === 'missing') missing++
  }
  const total = items.length
  const valid = Math.max(0, total - missing)
  const progressPct = valid === 0 ? 0 : Math.round((done / valid) * 100)
  return { total, done, queued, running, failed, missing, valid, progressPct }
}

export class WorkspaceStore {
  constructor(private readonly db: CoreDb) {}

  listWorkspaces(): WorkspaceRow[] {
    return this.db.select().from(workspaces).orderBy(asc(workspaces.createdAt)).all()
  }

  getWorkspace(id: string): WorkspaceRow | undefined {
    return this.db.select().from(workspaces).where(eq(workspaces.id, id)).get()
  }

  createWorkspace(input: { name?: string; rootPath: string }): WorkspaceRow {
    const absRoot = path.resolve(input.rootPath)
    if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
      throw new Error(`Directory does not exist: ${absRoot}`)
    }
    const existing = this.db.select().from(workspaces).where(eq(workspaces.rootPath, absRoot)).get()
    if (existing) return existing

    const now = new Date().toISOString()
    const row: WorkspaceRow = {
      id: `ws_${crypto.randomBytes(6).toString('hex')}`,
      name: input.name?.trim() || path.basename(absRoot),
      rootPath: absRoot,
      createdAt: now,
      updatedAt: now,
    }
    this.db.insert(workspaces).values(row).run()
    return row
  }

  deleteWorkspace(id: string): boolean {
    const res = this.db.delete(workspaces).where(eq(workspaces.id, id)).run()
    return res.changes > 0
  }

  listBatches(workspaceId: string): BatchWithStats[] {
    const rows = this.db
      .select()
      .from(batches)
      .where(eq(batches.workspaceId, workspaceId))
      .orderBy(asc(batches.createdAt))
      .all()

    return rows.map((batch) => {
      const items = this.db.select().from(batchItems).where(eq(batchItems.batchId, batch.id)).all()
      return { ...batch, stats: computeBatchStats(items) }
    })
  }

  getBatch(batchId: string): BatchWithStats | undefined {
    const batch = this.db.select().from(batches).where(eq(batches.id, batchId)).get()
    if (!batch) return undefined
    const items = this.db.select().from(batchItems).where(eq(batchItems.batchId, batch.id)).all()
    return { ...batch, stats: computeBatchStats(items) }
  }

  createBatch(input: {
    workspaceId: string
    name: string
    tag?: string
    strategyId: string
  }): BatchWithStats {
    const ws = this.getWorkspace(input.workspaceId)
    if (!ws) throw new Error(`Workspace not found: ${input.workspaceId}`)

    const now = new Date().toISOString()
    const id = `bat_${crypto.randomBytes(6).toString('hex')}`
    const tag =
      input.tag?.trim() ||
      input.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') ||
      id

    const row: BatchRow = {
      id,
      workspaceId: input.workspaceId,
      name: input.name.trim(),
      tag,
      strategyId: input.strategyId,
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    }
    this.db.insert(batches).values(row).run()
    syncBatchItems(this.db, id)
    const created = this.getBatch(id)
    if (!created) throw new Error(`Failed to create batch: ${id}`)
    return created
  }

  deleteBatch(batchId: string): boolean {
    const res = this.db.delete(batches).where(eq(batches.id, batchId)).run()
    return res.changes > 0
  }

  listBatchItems(batchId: string): BatchItemRow[] {
    return this.db
      .select()
      .from(batchItems)
      .where(eq(batchItems.batchId, batchId))
      .orderBy(asc(batchItems.relPath))
      .all()
  }

  updateItemCaption(batchId: string, itemId: string, caption: string): BatchItemRow {
    const now = new Date().toISOString()
    this.db
      .update(batchItems)
      .set({
        caption,
        status: caption.trim().length > 0 ? 'done' : 'queued',
        error: '',
        updatedAt: now,
      })
      .where(and(eq(batchItems.id, itemId), eq(batchItems.batchId, batchId)))
      .run()
    const updated = this.db
      .select()
      .from(batchItems)
      .where(and(eq(batchItems.id, itemId), eq(batchItems.batchId, batchId)))
      .get()
    if (!updated) throw new Error(`Batch item not found: ${itemId}`)
    return updated
  }

  requeueFailedItems(batchId: string): number {
    const now = new Date().toISOString()
    const res = this.db
      .update(batchItems)
      .set({ status: 'queued', error: '', reasoning: null, reasoningMs: null, updatedAt: now })
      .where(and(eq(batchItems.batchId, batchId), eq(batchItems.status, 'failed')))
      .run()
    return res.changes
  }

  requeueItem(batchId: string, itemId: string): BatchItemRow {
    const now = new Date().toISOString()
    this.db
      .update(batchItems)
      .set({
        status: 'queued',
        error: '',
        caption: '',
        reasoning: null,
        reasoningMs: null,
        updatedAt: now,
      })
      .where(and(eq(batchItems.id, itemId), eq(batchItems.batchId, batchId)))
      .run()
    const updated = this.db
      .select()
      .from(batchItems)
      .where(and(eq(batchItems.id, itemId), eq(batchItems.batchId, batchId)))
      .get()
    if (!updated) throw new Error(`Batch item not found: ${itemId}`)
    return updated
  }
}
