import crypto from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { CoreDb } from './db/index.js'
import { type EndpointRow, endpoints } from './db/schema.js'
import type { SecretsStore } from './secrets.js'

export const EndpointInputSchema = z.object({
  name: z.string().trim().min(1, '端点名称不能为空'),
  baseUrl: z.string().trim().url('请输入合法的 Base URL'),
  model: z.string().trim().min(1, '模型 ID 不能为空'),
  apiKey: z.string().optional(),
  isDefault: z.boolean().optional(),
  concurrency: z.number().int().min(1).max(32).optional(),
  timeoutSec: z.number().int().min(5).max(600).optional(),
  maxTokens: z.number().int().min(1).max(128000).nullable().optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  enableThinking: z.boolean().nullable().optional(),
  extraBody: z.record(z.string(), z.unknown()).nullable().optional(),
})

export type EndpointInput = z.infer<typeof EndpointInputSchema>

export interface EndpointPublic extends EndpointRow {
  hasApiKey: boolean
  extraBody: Record<string, unknown> | null
}

function parseExtraBodyJson(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    return null
  }
}

function serializeExtraBody(value: Record<string, unknown> | null | undefined): string | null {
  if (!value || Object.keys(value).length === 0) return null
  return JSON.stringify(value)
}

function toPublic(row: EndpointRow, secrets: SecretsStore): EndpointPublic {
  return {
    ...row,
    hasApiKey: secrets.has(row.id),
    extraBody: parseExtraBodyJson(row.extraBodyJson),
  }
}

export class EndpointStore {
  constructor(
    private readonly db: CoreDb,
    private readonly secrets: SecretsStore,
  ) {}

  list(): EndpointPublic[] {
    const rows = this.db.select().from(endpoints).orderBy(asc(endpoints.createdAt)).all()
    return rows.map((row) => toPublic(row, this.secrets))
  }

  get(id: string): EndpointPublic | undefined {
    const row = this.db.select().from(endpoints).where(eq(endpoints.id, id)).get()
    return row ? toPublic(row, this.secrets) : undefined
  }

  getDefault(): EndpointPublic | undefined {
    const def = this.db.select().from(endpoints).where(eq(endpoints.isDefault, true)).get()
    if (def) return toPublic(def, this.secrets)
    const first = this.db.select().from(endpoints).orderBy(asc(endpoints.createdAt)).get()
    return first ? toPublic(first, this.secrets) : undefined
  }

  create(input: EndpointInput): EndpointPublic {
    const parsed = EndpointInputSchema.parse(input)
    const now = new Date().toISOString()
    const id = `ep_${crypto.randomBytes(6).toString('hex')}`
    const existing = this.db.select().from(endpoints).all()
    const makeDefault = parsed.isDefault ?? existing.length === 0

    if (makeDefault) {
      this.db.update(endpoints).set({ isDefault: false, updatedAt: now }).run()
    }

    const row: EndpointRow = {
      id,
      name: parsed.name,
      baseUrl: parsed.baseUrl.replace(/\/+$/, ''),
      model: parsed.model,
      isDefault: makeDefault,
      concurrency: parsed.concurrency ?? 4,
      timeoutSec: parsed.timeoutSec ?? 60,
      maxTokens: parsed.maxTokens ?? null,
      temperature: parsed.temperature ?? null,
      enableThinking: parsed.enableThinking ?? null,
      extraBodyJson: serializeExtraBody(parsed.extraBody),
      createdAt: now,
      updatedAt: now,
    }

    this.db.insert(endpoints).values(row).run()
    if (parsed.apiKey !== undefined) {
      this.secrets.set(id, parsed.apiKey)
    }
    return toPublic(row, this.secrets)
  }

  update(id: string, patch: Partial<EndpointInput>): EndpointPublic {
    const current = this.db.select().from(endpoints).where(eq(endpoints.id, id)).get()
    if (!current) {
      throw new Error(`Endpoint not found: ${id}`)
    }
    const merged = EndpointInputSchema.parse({
      name: patch.name ?? current.name,
      baseUrl: patch.baseUrl ?? current.baseUrl,
      model: patch.model ?? current.model,
      apiKey: patch.apiKey,
      isDefault: patch.isDefault ?? current.isDefault,
      concurrency: patch.concurrency ?? current.concurrency,
      timeoutSec: patch.timeoutSec ?? current.timeoutSec,
      maxTokens: patch.maxTokens === undefined ? current.maxTokens : patch.maxTokens,
      temperature: patch.temperature === undefined ? current.temperature : patch.temperature,
      enableThinking:
        patch.enableThinking === undefined ? current.enableThinking : patch.enableThinking,
      extraBody:
        patch.extraBody === undefined ? parseExtraBodyJson(current.extraBodyJson) : patch.extraBody,
    })

    const now = new Date().toISOString()
    if (merged.isDefault) {
      this.db.update(endpoints).set({ isDefault: false, updatedAt: now }).run()
    }

    this.db
      .update(endpoints)
      .set({
        name: merged.name,
        baseUrl: merged.baseUrl.replace(/\/+$/, ''),
        model: merged.model,
        isDefault: Boolean(merged.isDefault),
        concurrency: merged.concurrency ?? current.concurrency,
        timeoutSec: merged.timeoutSec ?? current.timeoutSec,
        maxTokens: merged.maxTokens ?? null,
        temperature: merged.temperature ?? null,
        enableThinking: merged.enableThinking ?? null,
        extraBodyJson: serializeExtraBody(merged.extraBody),
        updatedAt: now,
      })
      .where(eq(endpoints.id, id))
      .run()

    if (patch.apiKey !== undefined && patch.apiKey.trim().length > 0) {
      this.secrets.set(id, patch.apiKey)
    }

    const updated = this.db.select().from(endpoints).where(eq(endpoints.id, id)).get()
    if (!updated) throw new Error(`Endpoint disappeared after update: ${id}`)
    return toPublic(updated, this.secrets)
  }

  setDefault(id: string): EndpointPublic {
    return this.update(id, { isDefault: true })
  }

  delete(id: string): void {
    const existing = this.db.select().from(endpoints).where(eq(endpoints.id, id)).get()
    if (!existing) return
    this.db.delete(endpoints).where(eq(endpoints.id, id)).run()
    this.secrets.delete(id)
    if (existing.isDefault) {
      const next = this.db.select().from(endpoints).orderBy(asc(endpoints.createdAt)).get()
      if (next) {
        this.db
          .update(endpoints)
          .set({ isDefault: true, updatedAt: new Date().toISOString() })
          .where(eq(endpoints.id, next.id))
          .run()
      }
    }
  }
}
