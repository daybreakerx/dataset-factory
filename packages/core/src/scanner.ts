import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { CoreDb } from './db/index.js'
import { batchItems, batches, workspaces } from './db/schema.js'

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.bmp',
  '.gif',
  '.avif',
])

export function isSupportedImageFile(filename: string): boolean {
  return SUPPORTED_IMAGE_EXTENSIONS.has(path.extname(filename).toLowerCase())
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Recursively scans a workspace folder (read-only) and returns sorted POSIX relative paths.
 */
export function scanImageFiles(rootPath: string): string[] {
  const absRoot = path.resolve(rootPath)
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    throw new Error(`Workspace directory does not exist: ${absRoot}`)
  }

  const results: string[] = []

  function walk(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = path.join(currentDir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.isFile() && isSupportedImageFile(entry.name)) {
        const rel = path.relative(absRoot, fullPath).split(path.sep).join('/')
        results.push(rel)
      }
    }
  }

  walk(absRoot)
  return results.sort((a, b) => naturalCollator.compare(a, b))
}

export interface SyncBatchResult {
  added: number
  missing: number
  restored: number
  total: number
}

/**
 * Syncs on-disk images from the workspace root into a batch without touching original files.
 */
export function syncBatchItems(db: CoreDb, batchId: string): SyncBatchResult {
  const batch = db.select().from(batches).where(eq(batches.id, batchId)).get()
  if (!batch) throw new Error(`Batch not found: ${batchId}`)
  const workspace = db.select().from(workspaces).where(eq(workspaces.id, batch.workspaceId)).get()
  if (!workspace) throw new Error(`Workspace not found: ${batch.workspaceId}`)

  const onDisk = new Set(scanImageFiles(workspace.rootPath))
  const existing = db.select().from(batchItems).where(eq(batchItems.batchId, batchId)).all()
  const existingMap = new Map(existing.map((item) => [item.relPath, item]))
  const now = new Date().toISOString()

  let added = 0
  let missing = 0
  let restored = 0

  for (const relPath of onDisk) {
    const item = existingMap.get(relPath)
    if (!item) {
      db.insert(batchItems)
        .values({
          id: `item_${crypto.randomBytes(6).toString('hex')}`,
          batchId,
          relPath,
          status: 'queued',
          caption: '',
          error: '',
          updatedAt: now,
        })
        .run()
      added++
    } else if (item.status === 'missing') {
      const nextStatus = item.caption.trim().length > 0 ? 'done' : 'queued'
      db.update(batchItems)
        .set({ status: nextStatus, error: '', updatedAt: now })
        .where(eq(batchItems.id, item.id))
        .run()
      restored++
    }
  }

  for (const item of existing) {
    if (!onDisk.has(item.relPath) && item.status !== 'missing') {
      db.update(batchItems)
        .set({
          status: 'missing',
          error: '源文件找不到了，可能被移动或删除',
          updatedAt: now,
        })
        .where(eq(batchItems.id, item.id))
        .run()
      missing++
    }
  }

  return {
    added,
    missing,
    restored,
    total: existing.length + added,
  }
}

export function resolveSafeWorkspaceFile(workspaceRoot: string, relPath: string): string {
  const root = path.resolve(workspaceRoot)
  const resolved = path.resolve(root, relPath)
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Path escapes workspace root: ${relPath}`)
  }
  return resolved
}
