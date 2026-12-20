import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, asc, desc, eq } from 'drizzle-orm'
import type { CoreDb } from './db/index.js'
import { type SessionMessageRow, type SessionRow, sessionMessages, sessions } from './db/schema.js'
import type { DataPaths } from './paths.js'

const SAFE_SESSION_ID_RE = /^[a-zA-Z0-9_-]+$/

function assertSafeSessionId(id: string): string {
  if (!SAFE_SESSION_ID_RE.test(id)) throw new Error(`Invalid session id: ${id}`)
  return id
}

export interface SessionWithMessages extends SessionRow {
  messages: SessionMessageRow[]
}

export class SessionStore {
  constructor(
    private readonly db: CoreDb,
    private readonly paths: DataPaths,
  ) {}

  listByStrategy(strategyId: string): SessionRow[] {
    return this.db
      .select()
      .from(sessions)
      .where(eq(sessions.strategyId, strategyId))
      .orderBy(desc(sessions.updatedAt))
      .all()
  }

  getLatestOrCreate(strategyId: string): SessionWithMessages {
    const latest = this.db
      .select()
      .from(sessions)
      .where(eq(sessions.strategyId, strategyId))
      .orderBy(desc(sessions.updatedAt))
      .get()
    if (latest) {
      const loaded = this.getWithMessages(latest.id)
      if (loaded) return loaded
    }
    return this.create(strategyId)
  }

  create(strategyId: string, title = ''): SessionWithMessages {
    const now = new Date().toISOString()
    const id = `ses_${crypto.randomBytes(6).toString('hex')}`
    const row: SessionRow = {
      id,
      strategyId,
      title,
      overrideEndpointId: null,
      createdAt: now,
      updatedAt: now,
    }
    this.db.insert(sessions).values(row).run()
    return { ...row, messages: [] }
  }

  getWithMessages(sessionId: string): SessionWithMessages | undefined {
    const session = this.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()
    if (!session) return undefined
    const messages = this.db
      .select()
      .from(sessionMessages)
      .where(eq(sessionMessages.sessionId, sessionId))
      .orderBy(asc(sessionMessages.createdAt))
      .all()
    return { ...session, messages }
  }

  setOverrideEndpoint(sessionId: string, endpointId: string | null): SessionRow {
    const now = new Date().toISOString()
    this.db
      .update(sessions)
      .set({ overrideEndpointId: endpointId, updatedAt: now })
      .where(eq(sessions.id, sessionId))
      .run()
    const updated = this.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()
    if (!updated) throw new Error(`Session not found: ${sessionId}`)
    return updated
  }

  saveAttachment(sessionId: string, originalFilename: string, buffer: Buffer): string {
    const ext = path.extname(originalFilename).toLowerCase() || '.jpg'
    const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.jpg'
    const filename = `${crypto.randomBytes(6).toString('hex')}${safeExt}`
    const dir = path.join(this.paths.sessionsDir, assertSafeSessionId(sessionId))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, filename), buffer)
    return `${sessionId}/${filename}`
  }

  resolveAttachmentPath(imageRelPath: string): string {
    const root = path.resolve(this.paths.sessionsDir)
    const resolved = path.resolve(root, imageRelPath)
    if (!resolved.startsWith(`${root}${path.sep}`)) {
      throw new Error(`Invalid session attachment path: ${imageRelPath}`)
    }
    return resolved
  }

  appendMessage(input: {
    sessionId: string
    role: 'user' | 'assistant'
    content: string
    reasoning?: string | null
    reasoningMs?: number | null
    imageRelPath?: string | null
    modelUsed?: string | null
    durationMs?: number | null
    suggestedRule?: string | null
  }): SessionMessageRow {
    const now = new Date().toISOString()
    const row: SessionMessageRow = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      reasoning: input.reasoning ?? null,
      reasoningMs: input.reasoningMs ?? null,
      imageRelPath: input.imageRelPath ?? null,
      modelUsed: input.modelUsed ?? null,
      durationMs: input.durationMs ?? null,
      suggestedRule: input.suggestedRule ?? null,
      ruleApplied: false,
      createdAt: now,
    }
    this.db.insert(sessionMessages).values(row).run()
    this.db.update(sessions).set({ updatedAt: now }).where(eq(sessions.id, input.sessionId)).run()
    return row
  }

  markRuleApplied(messageId: string, suggestedRule?: string, sessionId?: string): void {
    const condition = sessionId
      ? and(eq(sessionMessages.id, messageId), eq(sessionMessages.sessionId, sessionId))
      : eq(sessionMessages.id, messageId)
    this.db
      .update(sessionMessages)
      .set({
        ruleApplied: true,
        ...(suggestedRule !== undefined ? { suggestedRule } : {}),
      })
      .where(condition)
      .run()
  }

  delete(sessionId: string): boolean {
    const res = this.db.delete(sessions).where(eq(sessions.id, sessionId)).run()
    const dir = path.join(this.paths.sessionsDir, assertSafeSessionId(sessionId))
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    return res.changes > 0
  }
}
