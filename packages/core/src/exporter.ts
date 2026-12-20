import fs from 'node:fs'
import path from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import { zipSync } from 'fflate'
import type { CoreDb } from './db/index.js'
import { batchItems, batches, evalReviews, workspaces } from './db/schema.js'
import { resolveSafeWorkspaceFile } from './scanner.js'

export interface ExportDatasetOptions {
  batchId: string
  outputPath: string
  format?: 'zip' | 'dir'
  useAdoptedVersions?: boolean
  captionExt?: '.txt' | '.caption'
}

export interface ExportDatasetResult {
  outputPath: string
  format: 'zip' | 'dir'
  exportedCount: number
  adoptedOverrideCount: number
  skippedCount: number
}

function buildFlatBaseName(relPath: string, usedLower: Set<string>): string {
  const parsed = path.posix.parse(relPath)
  const dirPart = parsed.dir ? parsed.dir.replace(/\//g, '__') : ''
  const rawBase = parsed.name
  let candidate = !usedLower.has(rawBase.toLowerCase())
    ? rawBase
    : dirPart
      ? `${dirPart}__${rawBase}`
      : rawBase

  let seq = 2
  while (usedLower.has(candidate.toLowerCase())) {
    candidate = `${dirPart ? `${dirPart}__` : ''}${rawBase}_${seq}`
    seq++
  }
  usedLower.add(candidate.toLowerCase())
  return candidate
}

export function exportDataset(db: CoreDb, options: ExportDatasetOptions): ExportDatasetResult {
  const format = options.format ?? (options.outputPath.endsWith('.zip') ? 'zip' : 'dir')
  const useAdopted = options.useAdoptedVersions ?? true
  const captionExt = options.captionExt ?? '.txt'

  const batch = db.select().from(batches).where(eq(batches.id, options.batchId)).get()
  if (!batch) throw new Error(`Batch not found: ${options.batchId}`)
  const workspace = db.select().from(workspaces).where(eq(workspaces.id, batch.workspaceId)).get()
  if (!workspace) throw new Error(`Workspace not found: ${batch.workspaceId}`)

  const items = db
    .select()
    .from(batchItems)
    .where(and(eq(batchItems.batchId, batch.id), eq(batchItems.status, 'done')))
    .orderBy(asc(batchItems.relPath))
    .all()

  const adoptedMap = new Map<string, string>()
  if (useAdopted) {
    const reviews = db
      .select()
      .from(evalReviews)
      .where(eq(evalReviews.workspaceId, workspace.id))
      .all()
    for (const rev of reviews) {
      if (rev.adoptedBatchId && rev.adoptedBatchId !== batch.id) {
        const adoptedItem = db
          .select()
          .from(batchItems)
          .where(
            and(
              eq(batchItems.batchId, rev.adoptedBatchId),
              eq(batchItems.relPath, rev.relPath),
              eq(batchItems.status, 'done'),
            ),
          )
          .get()
        if (adoptedItem?.caption.trim()) {
          adoptedMap.set(rev.relPath, adoptedItem.caption)
        }
      }
    }
  }

  const usedNames = new Set<string>()
  let exportedCount = 0
  let adoptedOverrideCount = 0
  let skippedCount = 0

  const zipEntries: Record<string, Uint8Array> = {}
  const targetPath = path.resolve(options.outputPath)
  if (format === 'dir') {
    fs.mkdirSync(targetPath, { recursive: true })
  } else {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  }

  for (const item of items) {
    const absImg = resolveSafeWorkspaceFile(workspace.rootPath, item.relPath)
    if (!fs.existsSync(absImg)) {
      skippedCount++
      continue
    }

    const adoptedCaption = adoptedMap.get(item.relPath)
    const finalCaption = adoptedCaption ?? item.caption
    if (!finalCaption.trim()) {
      skippedCount++
      continue
    }
    if (adoptedCaption !== undefined) {
      adoptedOverrideCount++
    }

    const imgExt = path.extname(item.relPath).toLowerCase()
    const baseName = buildFlatBaseName(item.relPath, usedNames)
    const imgOutName = `${baseName}${imgExt}`
    const capOutName = `${baseName}${captionExt}`

    if (format === 'dir') {
      fs.copyFileSync(absImg, path.join(targetPath, imgOutName))
      fs.writeFileSync(path.join(targetPath, capOutName), finalCaption, 'utf8')
    } else {
      zipEntries[imgOutName] = new Uint8Array(fs.readFileSync(absImg))
      zipEntries[capOutName] = new TextEncoder().encode(finalCaption)
    }
    exportedCount++
  }

  if (format === 'zip') {
    const zipped = zipSync(zipEntries, { level: 0 })
    fs.writeFileSync(targetPath, zipped)
  }

  return {
    outputPath: targetPath,
    format,
    exportedCount,
    adoptedOverrideCount,
    skippedCount,
  }
}
