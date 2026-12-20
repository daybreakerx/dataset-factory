import crypto from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { CoreDb } from './db/index.js'
import {
  batchItems,
  batches,
  evalConfigs,
  evalReviews,
  evalScores,
  workspaces,
} from './db/schema.js'
import type { EndpointStore } from './endpoints.js'
import { type EvalDimension, evaluateCaption } from './llm.js'
import { resolveSafeWorkspaceFile } from './scanner.js'
import type { SecretsStore } from './secrets.js'

export const EvalDimensionSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  weight: z.number().min(0.1).max(10),
  enabled: z.boolean(),
  rubric1: z.string().default('有明显幻觉、关键主体错误或严重违背要求'),
  rubric2: z.string().default('主体基本准确，但存在次要遗漏或表达瑕疵'),
  rubric3: z.string().default('准确、完整、风格贴合，可直接用于训练'),
})

export const DEFAULT_EVAL_DIMENSIONS: EvalDimension[] = [
  {
    id: 'accuracy',
    name: '准确性',
    weight: 1.5,
    enabled: true,
    rubric1: '存在画面外臆测/幻觉，或主体、动作、颜色等关键事实明显写错',
    rubric2: '主体正确，但局部细节（如配饰、次要颜色、姿态）略有偏差',
    rubric3: '所有描述与原图完全吻合，无任何编造或事实错误',
  },
  {
    id: 'completeness',
    name: '完整性',
    weight: 1.2,
    enabled: true,
    rubric1: '遗漏核心主体、关键服装/道具或主要场景特征',
    rubric2: '覆盖主体与主要元素，但缺少光影、构图或环境氛围等次要信息',
    rubric3: '完整覆盖主体、动作、服装/材质、环境与光影等训练关键要素',
  },
  {
    id: 'conciseness',
    name: '简洁度',
    weight: 1.0,
    enabled: true,
    rubric1: '明显啰嗦、重复堆砌空洞形容词或夹杂无关解释',
    rubric2: '整体可读，但个别句子偏长或略显冗余',
    rubric3: '精炼自然，信息密度高，无废话',
  },
  {
    id: 'style',
    name: '风格一致',
    weight: 1.0,
    enabled: true,
    rubric1: '输出格式或语态严重偏离训练 caption 规范（如带标题、分点、主观赞美）',
    rubric2: '大体符合规范，但偶有主观词或句式不统一',
    rubric3: '客观克制，句式与训练描述规范高度一致',
  },
]

export interface EvalConfig {
  workspaceId: string
  endpointId: string | null
  dimensions: EvalDimension[]
  batchIds: string[]
  lowScoreThreshold: number
  flagAnyOnePoint: boolean
  updatedAt: string
}

export interface EvalConfigPatch {
  endpointId?: string | null
  dimensions?: EvalDimension[]
  batchIds?: string[]
  lowScoreThreshold?: number
  flagAnyOnePoint?: boolean
}

export interface EvalBatchSummary {
  batchId: string
  batchName: string
  avgScore: number
  scoredCount: number
  onePointCount: number
  threePointRate: number
  dimAverages: Record<string, number>
}

export interface EvalItemScoreDetail {
  batchId: string
  weightedScore: number
  dimScores: Record<string, number>
  hasOnePoint: boolean
  comment: string
  modelUsed: string
}

export interface EvalItemRowSummary {
  relPath: string
  isLowScore: boolean
  reviewed: boolean
  adoptedBatchId: string | null
  note: string
  scoresByBatch: Record<string, EvalItemScoreDetail>
}

export interface EvalSummary {
  config: EvalConfig
  totalItems: number
  scoredItems: number
  lowScoreCount: number
  pendingReviewCount: number
  reviewedCount: number
  adoptedCount: number
  bestBatchId: string | null
  weakestDimId: string | null
  batches: EvalBatchSummary[]
  items: EvalItemRowSummary[]
}

/**
 * Computes weighted average on a 1.0 - 3.0 scale from 3-point integer dimension scores.
 */
export function computeWeightedScore(
  dimensions: EvalDimension[],
  dimScores: Record<string, number>,
): { weightedScore: number; hasOnePoint: boolean } {
  let weightSum = 0
  let weightedTotal = 0
  let hasOnePoint = false

  for (const dim of dimensions) {
    if (!dim.enabled) continue
    const score = dimScores[dim.id]
    if (typeof score !== 'number') continue
    if (score <= 1) hasOnePoint = true
    weightedTotal += score * dim.weight
    weightSum += dim.weight
  }

  const weightedScore = weightSum === 0 ? 0 : Math.round((weightedTotal / weightSum) * 100) / 100
  return { weightedScore, hasOnePoint }
}

export function isItemLowScore(
  scores: Array<{ weightedScore: number; hasOnePoint: boolean }>,
  lowScoreThreshold: number,
  flagAnyOnePoint: boolean,
): boolean {
  if (scores.length === 0) return false
  return scores.some(
    (s) => s.weightedScore < lowScoreThreshold || (flagAnyOnePoint && s.hasOnePoint),
  )
}

export class EvalService {
  constructor(
    private readonly db: CoreDb,
    private readonly endpoints: EndpointStore,
    private readonly secrets: SecretsStore,
    private readonly evaluateFn: typeof evaluateCaption = evaluateCaption,
  ) {}

  getOrCreateConfig(workspaceId: string): EvalConfig {
    const existing = this.db
      .select()
      .from(evalConfigs)
      .where(eq(evalConfigs.workspaceId, workspaceId))
      .get()

    if (existing) {
      return {
        workspaceId: existing.workspaceId,
        endpointId: existing.endpointId,
        dimensions: JSON.parse(existing.dimensionsJson) as EvalDimension[],
        batchIds: JSON.parse(existing.batchIdsJson) as string[],
        lowScoreThreshold: existing.lowScoreThreshold,
        flagAnyOnePoint: existing.flagAnyOnePoint,
        updatedAt: existing.updatedAt,
      }
    }

    const wsBatches = this.db
      .select()
      .from(batches)
      .where(eq(batches.workspaceId, workspaceId))
      .all()
    const now = new Date().toISOString()
    const defaultBatchIds = wsBatches.map((b) => b.id)

    this.db
      .insert(evalConfigs)
      .values({
        workspaceId,
        endpointId: null,
        dimensionsJson: JSON.stringify(DEFAULT_EVAL_DIMENSIONS),
        batchIdsJson: JSON.stringify(defaultBatchIds),
        lowScoreThreshold: 2.0,
        flagAnyOnePoint: true,
        updatedAt: now,
      })
      .run()

    return {
      workspaceId,
      endpointId: null,
      dimensions: DEFAULT_EVAL_DIMENSIONS,
      batchIds: defaultBatchIds,
      lowScoreThreshold: 2.0,
      flagAnyOnePoint: true,
      updatedAt: now,
    }
  }

  updateConfig(workspaceId: string, patch: EvalConfigPatch): EvalConfig {
    const current = this.getOrCreateConfig(workspaceId)
    const nextDimensions = patch.dimensions
      ? z.array(EvalDimensionSchema).min(1).parse(patch.dimensions)
      : current.dimensions
    const nextThreshold =
      patch.lowScoreThreshold !== undefined
        ? Math.min(3.0, Math.max(1.0, Math.round(patch.lowScoreThreshold * 10) / 10))
        : current.lowScoreThreshold
    const next: EvalConfig = {
      workspaceId,
      endpointId: patch.endpointId === undefined ? current.endpointId : patch.endpointId,
      dimensions: nextDimensions,
      batchIds: patch.batchIds ?? current.batchIds,
      lowScoreThreshold: nextThreshold,
      flagAnyOnePoint: patch.flagAnyOnePoint ?? current.flagAnyOnePoint,
      updatedAt: new Date().toISOString(),
    }

    this.db
      .update(evalConfigs)
      .set({
        endpointId: next.endpointId,
        dimensionsJson: JSON.stringify(next.dimensions),
        batchIdsJson: JSON.stringify(next.batchIds),
        lowScoreThreshold: next.lowScoreThreshold,
        flagAnyOnePoint: next.flagAnyOnePoint,
        updatedAt: next.updatedAt,
      })
      .where(eq(evalConfigs.workspaceId, workspaceId))
      .run()

    return next
  }

  upsertReview(
    workspaceId: string,
    relPath: string,
    patch: { reviewed?: boolean; adoptedBatchId?: string | null; note?: string },
  ): void {
    const existing = this.db
      .select()
      .from(evalReviews)
      .where(and(eq(evalReviews.workspaceId, workspaceId), eq(evalReviews.relPath, relPath)))
      .get()
    const now = new Date().toISOString()

    if (existing) {
      this.db
        .update(evalReviews)
        .set({
          reviewed: patch.reviewed ?? existing.reviewed,
          adoptedBatchId:
            patch.adoptedBatchId === undefined ? existing.adoptedBatchId : patch.adoptedBatchId,
          note: patch.note ?? existing.note,
          updatedAt: now,
        })
        .where(eq(evalReviews.id, existing.id))
        .run()
    } else {
      this.db
        .insert(evalReviews)
        .values({
          id: `rev_${crypto.randomBytes(6).toString('hex')}`,
          workspaceId,
          relPath,
          reviewed: patch.reviewed ?? false,
          adoptedBatchId: patch.adoptedBatchId ?? null,
          note: patch.note ?? '',
          updatedAt: now,
        })
        .run()
    }
  }

  clearResults(workspaceId: string): void {
    this.db.delete(evalScores).where(eq(evalScores.workspaceId, workspaceId)).run()
    this.db.delete(evalReviews).where(eq(evalReviews.workspaceId, workspaceId)).run()
  }

  async runEvaluation(
    workspaceId: string,
    options?: {
      rescoreAll?: boolean
      signal?: AbortSignal
      onProgress?: (progress: { completed: number; total: number; relPath: string }) => void
    },
  ): Promise<{ scored: number; skipped: number; failed: number }> {
    const workspace = this.db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).get()
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`)

    const config = this.getOrCreateConfig(workspaceId)
    const endpoint =
      (config.endpointId ? this.endpoints.get(config.endpointId) : undefined) ??
      this.endpoints.getDefault()
    if (!endpoint) throw new Error('尚未配置可用的评测模型端点')

    const apiKey = this.secrets.get(endpoint.id)
    const wsBatches = this.db
      .select()
      .from(batches)
      .where(eq(batches.workspaceId, workspaceId))
      .all()
    const wsBatchIdSet = new Set(wsBatches.map((b) => b.id))
    const targetBatchIds = config.batchIds.filter((id) => wsBatchIdSet.has(id))
    if (targetBatchIds.length === 0) {
      return { scored: 0, skipped: 0, failed: 0 }
    }

    if (options?.rescoreAll) {
      this.db.delete(evalScores).where(eq(evalScores.workspaceId, workspaceId)).run()
    }

    const doneItems = this.db
      .select()
      .from(batchItems)
      .where(and(inArray(batchItems.batchId, targetBatchIds), eq(batchItems.status, 'done')))
      .all()

    const existingScores = this.db
      .select()
      .from(evalScores)
      .where(eq(evalScores.workspaceId, workspaceId))
      .all()
    const scoredKeys = new Set(existingScores.map((s) => `${s.batchId}::${s.relPath}`))

    const tasks = doneItems.filter((item) => {
      if (!item.caption.trim()) return false
      return options?.rescoreAll || !scoredKeys.has(`${item.batchId}::${item.relPath}`)
    })

    const skipped = doneItems.length - tasks.length
    let scored = 0
    let failed = 0
    let completed = 0
    let cursor = 0

    const worker = async (): Promise<void> => {
      while (!options?.signal?.aborted) {
        const idx = cursor++
        const item = tasks[idx]
        if (!item) return

        try {
          const absImagePath = resolveSafeWorkspaceFile(workspace.rootPath, item.relPath)
          const judge = await this.evaluateFn({
            endpoint,
            apiKey,
            absImagePath,
            caption: item.caption,
            dimensions: config.dimensions,
            signal: options?.signal,
          })

          const { weightedScore, hasOnePoint } = computeWeightedScore(
            config.dimensions,
            judge.dimScores,
          )
          const now = new Date().toISOString()

          const existing = this.db
            .select()
            .from(evalScores)
            .where(
              and(
                eq(evalScores.workspaceId, workspaceId),
                eq(evalScores.batchId, item.batchId),
                eq(evalScores.relPath, item.relPath),
              ),
            )
            .get()

          if (existing) {
            this.db
              .update(evalScores)
              .set({
                weightedScore,
                dimScoresJson: JSON.stringify(judge.dimScores),
                hasOnePoint,
                comment: judge.comment,
                modelUsed: judge.model,
                updatedAt: now,
              })
              .where(eq(evalScores.id, existing.id))
              .run()
          } else {
            this.db
              .insert(evalScores)
              .values({
                id: `evs_${crypto.randomBytes(6).toString('hex')}`,
                workspaceId,
                batchId: item.batchId,
                relPath: item.relPath,
                weightedScore,
                dimScoresJson: JSON.stringify(judge.dimScores),
                hasOnePoint,
                comment: judge.comment,
                modelUsed: judge.model,
                updatedAt: now,
              })
              .run()
          }
          scored++
        } catch {
          if (options?.signal?.aborted) return
          failed++
        }
        if (!options?.signal?.aborted) {
          completed++
          options?.onProgress?.({ completed, total: tasks.length, relPath: item.relPath })
        }
      }
    }

    const workerCount = Math.min(Math.max(1, endpoint.concurrency), Math.max(1, tasks.length))
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
    return { scored, skipped, failed }
  }

  getSummary(workspaceId: string): EvalSummary {
    const config = this.getOrCreateConfig(workspaceId)
    const wsBatches = this.db
      .select()
      .from(batches)
      .where(eq(batches.workspaceId, workspaceId))
      .all()
    const selectedBatches = wsBatches.filter((b) => config.batchIds.includes(b.id))
    const selectedIds = selectedBatches.map((b) => b.id)

    const allDoneItems =
      selectedIds.length > 0
        ? this.db
            .select()
            .from(batchItems)
            .where(and(inArray(batchItems.batchId, selectedIds), eq(batchItems.status, 'done')))
            .all()
        : []

    const uniqueRelPaths = Array.from(new Set(allDoneItems.map((i) => i.relPath))).sort()

    const scoreRows = this.db
      .select()
      .from(evalScores)
      .where(eq(evalScores.workspaceId, workspaceId))
      .all()
      .filter((s) => selectedIds.includes(s.batchId))

    const reviewRows = this.db
      .select()
      .from(evalReviews)
      .where(eq(evalReviews.workspaceId, workspaceId))
      .all()
    const reviewByRel = new Map(reviewRows.map((r) => [r.relPath, r]))

    const scoresByRel = new Map<string, Record<string, EvalItemScoreDetail>>()
    for (const s of scoreRows) {
      let map = scoresByRel.get(s.relPath)
      if (!map) {
        map = {}
        scoresByRel.set(s.relPath, map)
      }
      map[s.batchId] = {
        batchId: s.batchId,
        weightedScore: s.weightedScore,
        dimScores: JSON.parse(s.dimScoresJson) as Record<string, number>,
        hasOnePoint: s.hasOnePoint,
        comment: s.comment,
        modelUsed: s.modelUsed,
      }
    }

    const enabledDims = config.dimensions.filter((d) => d.enabled)

    const batchSummaries: EvalBatchSummary[] = selectedBatches
      .map((batch) => {
        const bScores = scoreRows.filter((s) => s.batchId === batch.id)
        const count = bScores.length
        const avgScore =
          count === 0
            ? 0
            : Math.round((bScores.reduce((acc, s) => acc + s.weightedScore, 0) / count) * 100) / 100
        const onePointCount = bScores.filter((s) => s.hasOnePoint).length
        const threePointCount = bScores.filter((s) => s.weightedScore >= 2.95).length
        const dimAverages: Record<string, number> = {}
        for (const dim of enabledDims) {
          const vals: number[] = []
          for (const s of bScores) {
            const parsed = JSON.parse(s.dimScoresJson) as Record<string, number>
            const v = parsed[dim.id]
            if (typeof v === 'number') vals.push(v)
          }
          dimAverages[dim.id] =
            vals.length === 0
              ? 0
              : Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
        }
        return {
          batchId: batch.id,
          batchName: batch.name,
          avgScore,
          scoredCount: count,
          onePointCount,
          threePointRate: count === 0 ? 0 : Math.round((threePointCount / count) * 100) / 100,
          dimAverages,
        }
      })
      .sort((a, b) => b.avgScore - a.avgScore)

    const bestBatch = batchSummaries.find((b) => b.scoredCount > 0) ?? null
    let weakestDimId: string | null = null
    if (bestBatch) {
      let minScore = Number.POSITIVE_INFINITY
      for (const dim of enabledDims) {
        const val = bestBatch.dimAverages[dim.id] ?? 0
        if (val > 0 && val < minScore) {
          minScore = val
          weakestDimId = dim.id
        }
      }
    }

    let scoredItems = 0
    let lowScoreCount = 0
    let pendingReviewCount = 0
    let reviewedCount = 0
    let adoptedCount = 0

    const items: EvalItemRowSummary[] = uniqueRelPaths.map((relPath) => {
      const scoresMap = scoresByRel.get(relPath) ?? {}
      const scoreValues = Object.values(scoresMap)
      if (scoreValues.length > 0) scoredItems++
      const low = isItemLowScore(scoreValues, config.lowScoreThreshold, config.flagAnyOnePoint)
      const rev = reviewByRel.get(relPath)
      const reviewed = rev?.reviewed ?? false
      const adoptedBatchId = rev?.adoptedBatchId ?? null
      if (low) {
        lowScoreCount++
        if (!reviewed) pendingReviewCount++
      }
      if (reviewed) reviewedCount++
      if (adoptedBatchId) adoptedCount++
      return {
        relPath,
        isLowScore: low,
        reviewed,
        adoptedBatchId,
        note: rev?.note ?? '',
        scoresByBatch: scoresMap,
      }
    })

    return {
      config,
      totalItems: uniqueRelPaths.length,
      scoredItems,
      lowScoreCount,
      pendingReviewCount,
      reviewedCount,
      adoptedCount,
      bestBatchId: bestBatch?.batchId ?? null,
      weakestDimId,
      batches: batchSummaries,
      items,
    }
  }

  exportReportCsv(workspaceId: string): string {
    const summary = this.getSummary(workspaceId)
    const batchHeaders = summary.batches.map((b) => b.batchName)
    const header = [
      'rel_path',
      ...batchHeaders,
      'is_low_score',
      'reviewed',
      'adopted_batch',
      'note',
    ]
    const batchNameById = new Map(summary.batches.map((b) => [b.batchId, b.batchName]))

    const escapeCsv = (val: string) => {
      if (/[",\n\r]/.test(val)) return `"${val.replace(/"/g, '""')}"`
      return val
    }

    const lines = [header.map(escapeCsv).join(',')]
    for (const item of summary.items) {
      const row = [
        item.relPath,
        ...summary.batches.map((b) => {
          const s = item.scoresByBatch[b.batchId]
          return s ? s.weightedScore.toFixed(2) : ''
        }),
        item.isLowScore ? 'yes' : 'no',
        item.reviewed ? 'yes' : 'no',
        item.adoptedBatchId ? (batchNameById.get(item.adoptedBatchId) ?? item.adoptedBatchId) : '',
        item.note,
      ]
      lines.push(row.map(escapeCsv).join(','))
    }
    return `${lines.join('\n')}\n`
  }
}
