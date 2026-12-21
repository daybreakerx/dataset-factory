import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  type CoreContext,
  EndpointInputSchema,
  EvalDimensionSchema,
  buildSystemPrompt,
  exportDataset,
  getOrCreateThumbnail,
  redactSecrets,
  resolveSafeWorkspaceFile,
  streamTrialChat,
  summarizeRule,
  syncBatchItems,
  testEndpointConnection,
} from '@dataset-factory/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'

const MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
}

function sanitizeDownloadName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^\w.-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '')
  return cleaned || fallback
}

function getMime(filePath: string): string {
  return MIME_MAP[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

export interface ServerDeps {
  streamTrialChatFn?: typeof streamTrialChat
  summarizeRuleFn?: typeof summarizeRule
  testEndpointFn?: typeof testEndpointConnection
}

export function createApiRoutes(ctx: CoreContext, deps: ServerDeps = {}) {
  const trialChatFn = deps.streamTrialChatFn ?? streamTrialChat
  const summarizeFn = deps.summarizeRuleFn ?? summarizeRule
  const testConnFn = deps.testEndpointFn ?? testEndpointConnection

  const api = new Hono()
    .get('/health', (c) => c.json({ ok: true, dataDir: ctx.paths.root }))

    // ================= Endpoints =================
    .get('/endpoints', (c) => c.json({ items: ctx.endpoints.list() }))
    .post('/endpoints', zValidator('json', EndpointInputSchema), (c) => {
      const created = ctx.endpoints.create(c.req.valid('json'))
      return c.json(created, 201)
    })
    .patch('/endpoints/:id', zValidator('json', EndpointInputSchema.partial()), (c) => {
      const updated = ctx.endpoints.update(c.req.param('id'), c.req.valid('json'))
      return c.json(updated)
    })
    .post('/endpoints/:id/default', (c) => {
      const updated = ctx.endpoints.setDefault(c.req.param('id'))
      return c.json(updated)
    })
    .delete('/endpoints/:id', (c) => {
      ctx.endpoints.delete(c.req.param('id'))
      return c.json({ ok: true })
    })
    .post('/endpoints/:id/test', async (c) => {
      const ep = ctx.endpoints.get(c.req.param('id'))
      if (!ep) return c.json({ error: 'Endpoint not found' }, 404)
      const apiKey = ctx.secrets.get(ep.id)
      const result = await testConnFn(ep, apiKey, c.req.raw.signal)
      return c.json(result)
    })

    // ================= Strategies =================
    .get('/strategies', (c) => c.json({ items: ctx.strategies.list() }))
    .get('/strategies/:id', (c) => {
      const strategy = ctx.strategies.get(c.req.param('id'))
      if (!strategy) return c.json({ error: 'Strategy not found' }, 404)
      return c.json(strategy)
    })
    .post(
      '/strategies',
      zValidator(
        'json',
        z.object({
          name: z.string().trim().min(1),
          description: z.string().optional(),
          endpointId: z.string().nullable().optional(),
          skillIds: z.array(z.string()).optional(),
          body: z.string().default(''),
        }),
      ),
      (c) => {
        const saved = ctx.strategies.save(c.req.valid('json'))
        return c.json(saved, 201)
      },
    )
    .put(
      '/strategies/:id',
      zValidator(
        'json',
        z.object({
          name: z.string().trim().min(1),
          description: z.string().optional(),
          endpointId: z.string().nullable().optional(),
          skillIds: z.array(z.string()).optional(),
          body: z.string(),
        }),
      ),
      (c) => {
        const saved = ctx.strategies.save({ id: c.req.param('id'), ...c.req.valid('json') })
        return c.json(saved)
      },
    )
    .post('/strategies/:id/duplicate', (c) => {
      const copy = ctx.strategies.duplicate(c.req.param('id'))
      return c.json(copy, 201)
    })
    .delete('/strategies/:id', (c) => {
      const deleted = ctx.strategies.delete(c.req.param('id'))
      if (!deleted) return c.json({ error: 'Strategy not found' }, 404)
      return c.json({ ok: true })
    })

    // ================= Skills =================
    .get('/skills', (c) => c.json({ items: ctx.skills.list() }))
    .get('/skills/:id', (c) => {
      const detail = ctx.skills.get(c.req.param('id'))
      if (!detail) return c.json({ error: 'Skill not found' }, 404)
      return c.json(detail)
    })
    .post(
      '/skills',
      zValidator('json', z.object({ id: z.string().min(1), description: z.string().optional() })),
      (c) => {
        const { id, description } = c.req.valid('json')
        const created = ctx.skills.create(id, description)
        return c.json(created, 201)
      },
    )
    .post('/skills/:id/rename', zValidator('json', z.object({ newId: z.string().min(1) })), (c) => {
      const oldId = c.req.param('id')
      const { newId } = c.req.valid('json')
      const renamed = ctx.skills.rename(oldId, newId)
      ctx.strategies.renameSkillReference(oldId, newId)
      return c.json(renamed)
    })
    .put(
      '/skills/:id/file',
      zValidator('json', z.object({ path: z.string().min(1), content: z.string() })),
      (c) => {
        const { path: relPath, content } = c.req.valid('json')
        ctx.skills.writeFile(c.req.param('id'), relPath, content)
        const updated = ctx.skills.get(c.req.param('id'))
        return c.json(updated)
      },
    )
    .delete('/skills/:id/file', zValidator('json', z.object({ path: z.string().min(1) })), (c) => {
      ctx.skills.deleteFile(c.req.param('id'), c.req.valid('json').path)
      const updated = ctx.skills.get(c.req.param('id'))
      return c.json(updated)
    })
    .delete('/skills/:id', (c) => {
      const id = c.req.param('id')
      const deleted = ctx.skills.delete(id)
      if (!deleted) return c.json({ error: 'Skill not found' }, 404)
      ctx.strategies.removeSkillReference(id)
      return c.json({ ok: true })
    })

    // ================= Trial Chat Sessions =================
    .get('/strategies/:id/session', (c) => {
      const session = ctx.sessions.getLatestOrCreate(c.req.param('id'))
      return c.json(session)
    })
    .post('/strategies/:id/session/reset', (c) => {
      const session = ctx.sessions.create(c.req.param('id'))
      return c.json(session, 201)
    })
    .patch(
      '/sessions/:id/endpoint',
      zValidator('json', z.object({ endpointId: z.string().nullable() })),
      (c) => {
        const updated = ctx.sessions.setOverrideEndpoint(
          c.req.param('id'),
          c.req.valid('json').endpointId,
        )
        return c.json(updated)
      },
    )
    .post('/sessions/:id/attachments', async (c) => {
      const formData = await c.req.formData()
      const file = formData.get('file')
      if (!file || !(file instanceof File)) {
        return c.json({ error: 'Missing file field' }, 400)
      }
      const buf = Buffer.from(await file.arrayBuffer())
      const imageRelPath = ctx.sessions.saveAttachment(c.req.param('id'), file.name, buf)
      return c.json({ imageRelPath }, 201)
    })
    .get('/sessions/:id/attachments/:filename', (c) => {
      const rel = `${c.req.param('id')}/${c.req.param('filename')}`
      const abs = ctx.sessions.resolveAttachmentPath(rel)
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile())
        return c.json({ error: 'Attachment not found' }, 404)
      return new Response(fs.readFileSync(abs), {
        headers: {
          'Content-Type': getMime(abs),
          'Cache-Control': 'private, max-age=3600',
        },
      })
    })
    .post(
      '/sessions/:id/chat',
      zValidator(
        'json',
        z.object({
          content: z.string().default(''),
          imageRelPath: z.string().nullable().optional(),
          overrideEndpointId: z.string().nullable().optional(),
        }),
      ),
      async (c) => {
        const sessionId = c.req.param('id')
        const body = c.req.valid('json')
        const session = ctx.sessions.getWithMessages(sessionId)
        if (!session) return c.json({ error: 'Session not found' }, 404)

        const strategy = ctx.strategies.get(session.strategyId)
        if (!strategy) return c.json({ error: 'Strategy not found' }, 404)

        const effectiveEpId =
          body.overrideEndpointId !== undefined
            ? body.overrideEndpointId
            : (session.overrideEndpointId ?? strategy.endpointId)
        const endpoint =
          (effectiveEpId ? ctx.endpoints.get(effectiveEpId) : undefined) ??
          ctx.endpoints.getDefault()
        if (!endpoint) return c.json({ error: '尚未配置可用的模型端点' }, 400)

        const isFirstUserTurn = !session.messages.some((m) => m.role === 'user')
        const userText = body.content.trim() || '请为这张图片写一段训练描述。'
        if (body.imageRelPath && !body.imageRelPath.startsWith(`${sessionId}/`)) {
          return c.json({ error: 'Attachment does not belong to this session' }, 400)
        }
        const userMsg = ctx.sessions.appendMessage({
          sessionId,
          role: 'user',
          content: userText,
          imageRelPath: body.imageRelPath ?? null,
        })

        const updatedSession = ctx.sessions.getWithMessages(sessionId)
        const turns = (updatedSession?.messages ?? []).map((m) => ({
          role: m.role,
          content: m.content,
          absImagePath: m.imageRelPath ? ctx.sessions.resolveAttachmentPath(m.imageRelPath) : null,
        }))

        const systemPrompt = buildSystemPrompt(
          strategy.body,
          ctx.skills.composeContext(strategy.skillIds),
        )
        const apiKey = ctx.secrets.get(endpoint.id)
        const allSecrets = ctx.secrets.listAllValues()

        return streamSSE(c, async (stream) => {
          const upstreamAbort = new AbortController()
          const onClientAbort = () => upstreamAbort.abort()
          if (c.req.raw.signal.aborted) {
            upstreamAbort.abort()
            return
          }
          c.req.raw.signal.addEventListener('abort', onClientAbort, { once: true })
          stream.onAbort(onClientAbort)

          let gen: ReturnType<typeof trialChatFn> | null = null
          try {
            await stream.writeSSE({ event: 'user', data: JSON.stringify(userMsg) })
            gen = trialChatFn({
              endpoint,
              apiKey,
              systemPrompt,
              turns,
              signal: upstreamAbort.signal,
            })
            let next = await gen.next()
            while (!next.done) {
              if (upstreamAbort.signal.aborted) return
              const chunk = next.value
              if (chunk.kind === 'reasoning') {
                await stream.writeSSE({
                  event: 'reasoning',
                  data: JSON.stringify({ text: chunk.text }),
                })
              } else {
                await stream.writeSSE({
                  event: 'delta',
                  data: JSON.stringify({ text: chunk.text }),
                })
              }
              next = await gen.next()
            }
            if (upstreamAbort.signal.aborted) return
            const finalResult = next.value
            if (!finalResult.fullText.trim()) {
              const reasonHint =
                finalResult.finishReason === 'length' && finalResult.reasoning
                  ? '模型输出被 max_tokens 截断，思考过程耗尽了输出预算；请调大 max_tokens 或关闭思考模式'
                  : finalResult.finishReason === 'length'
                    ? '模型输出被 max_tokens 截断，未返回正文内容；请调大 max_tokens'
                    : finalResult.finishReason
                      ? `模型没有返回正文内容（finish_reason=${finalResult.finishReason}）`
                      : '模型没有返回正文内容'
              await stream.writeSSE({
                event: 'error',
                data: JSON.stringify({ error: reasonHint }),
              })
              return
            }
            const assistantMsg = ctx.sessions.appendMessage({
              sessionId,
              role: 'assistant',
              content: finalResult.fullText,
              reasoning: finalResult.reasoning || null,
              reasoningMs: finalResult.reasoningMs,
              modelUsed: finalResult.model,
              durationMs: finalResult.durationMs,
              suggestedRule: !isFirstUserTurn && body.content.trim() ? body.content.trim() : null,
            })
            await stream.writeSSE({ event: 'done', data: JSON.stringify(assistantMsg) })
          } catch (err) {
            if (upstreamAbort.signal.aborted) return
            const rawMsg = err instanceof Error ? err.message : String(err)
            await stream.writeSSE({
              event: 'error',
              data: JSON.stringify({ error: redactSecrets(rawMsg, allSecrets) }),
            })
          } finally {
            c.req.raw.signal.removeEventListener('abort', onClientAbort)
            if (upstreamAbort.signal.aborted && gen) {
              try {
                await gen.return({
                  fullText: '',
                  reasoning: '',
                  durationMs: 0,
                  reasoningMs: null,
                  model: endpoint.model,
                  finishReason: null,
                })
              } catch {
                // ignore generator cleanup errors after abort
              }
            }
          }
        })
      },
    )
    .post(
      '/sessions/:id/summarize-rule',
      zValidator('json', z.object({ instruction: z.string().trim().min(1) })),
      async (c) => {
        const session = ctx.sessions.getWithMessages(c.req.param('id'))
        if (!session) return c.json({ error: 'Session not found' }, 404)
        const strategy = ctx.strategies.get(session.strategyId)
        if (!strategy) return c.json({ error: 'Strategy not found' }, 404)

        const epId = session.overrideEndpointId ?? strategy.endpointId
        const endpoint = (epId ? ctx.endpoints.get(epId) : undefined) ?? ctx.endpoints.getDefault()
        if (!endpoint) return c.json({ error: '尚未配置可用的模型端点' }, 400)

        const rule = await summarizeFn({
          endpoint,
          apiKey: ctx.secrets.get(endpoint.id),
          instruction: c.req.valid('json').instruction,
          existingPrompt: strategy.body,
          signal: c.req.raw.signal,
        })
        return c.json({ rule })
      },
    )
    .post(
      '/sessions/:id/messages/:messageId/apply-rule',
      zValidator('json', z.object({ rule: z.string().trim().min(1) })),
      (c) => {
        const session = ctx.sessions.getWithMessages(c.req.param('id'))
        if (!session) return c.json({ error: 'Session not found' }, 404)
        const strategy = ctx.strategies.get(session.strategyId)
        if (!strategy) return c.json({ error: 'Strategy not found' }, 404)

        const messageId = c.req.param('messageId')
        if (!session.messages.some((m) => m.id === messageId)) {
          return c.json({ error: 'Message not found in session' }, 404)
        }
        const { rule } = c.req.valid('json')
        let nextBody = strategy.body
        if (!nextBody.includes(rule)) {
          nextBody = `${nextBody.trimEnd()}\n- ${rule}`
        }
        const saved = ctx.strategies.save({
          ...strategy,
          body: nextBody,
        })
        ctx.sessions.markRuleApplied(messageId, rule, session.id)
        return c.json({ strategy: saved, rule })
      },
    )

    // ================= Workspaces & Batches =================
    .get('/workspaces', (c) => c.json({ items: ctx.workspaces.listWorkspaces() }))
    .post(
      '/workspaces',
      zValidator('json', z.object({ name: z.string().optional(), rootPath: z.string().min(1) })),
      (c) => {
        const ws = ctx.workspaces.createWorkspace(c.req.valid('json'))
        return c.json(ws, 201)
      },
    )
    .delete('/workspaces/:id', (c) => {
      const deleted = ctx.workspaces.deleteWorkspace(c.req.param('id'))
      if (!deleted) return c.json({ error: 'Workspace not found' }, 404)
      return c.json({ ok: true })
    })
    .get('/workspaces/:id/media', async (c) => {
      const ws = ctx.workspaces.getWorkspace(c.req.param('id'))
      if (!ws) return c.json({ error: 'Workspace not found' }, 404)
      const relPath = c.req.query('path')
      if (!relPath) return c.json({ error: 'Missing path query' }, 400)
      const absPath = resolveSafeWorkspaceFile(ws.rootPath, relPath)
      if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile())
        return c.json({ error: 'File not found' }, 404)

      const useThumb = c.req.query('thumb') === '1'
      const target = useThumb ? await getOrCreateThumbnail(ctx.paths, absPath) : absPath
      return new Response(fs.readFileSync(target), {
        headers: {
          'Content-Type': getMime(target),
          'Cache-Control': 'private, max-age=3600',
        },
      })
    })
    .get('/workspaces/:id/batches', (c) => {
      const items = ctx.workspaces.listBatches(c.req.param('id'))
      return c.json({ items })
    })
    .post(
      '/workspaces/:id/batches',
      zValidator(
        'json',
        z.object({
          name: z.string().trim().min(1),
          tag: z.string().optional(),
          strategyId: z.string().min(1),
        }),
      ),
      (c) => {
        const created = ctx.workspaces.createBatch({
          workspaceId: c.req.param('id'),
          ...c.req.valid('json'),
        })
        return c.json(created, 201)
      },
    )
    .delete('/batches/:id', (c) => {
      const deleted = ctx.workspaces.deleteBatch(c.req.param('id'))
      if (!deleted) return c.json({ error: 'Batch not found' }, 404)
      return c.json({ ok: true })
    })
    .post('/batches/:id/sync', (c) => {
      const result = syncBatchItems(ctx.db, c.req.param('id'))
      const batch = ctx.workspaces.getBatch(c.req.param('id'))
      return c.json({ sync: result, batch })
    })
    .get('/batches/:id/items', (c) => {
      const batch = ctx.workspaces.getBatch(c.req.param('id'))
      if (!batch) return c.json({ error: 'Batch not found' }, 404)
      const items = ctx.workspaces.listBatchItems(batch.id)
      return c.json({ batch, items })
    })
    .patch(
      '/batches/:id/items/:itemId',
      zValidator('json', z.object({ caption: z.string() })),
      (c) => {
        const updated = ctx.workspaces.updateItemCaption(
          c.req.param('id'),
          c.req.param('itemId'),
          c.req.valid('json').caption,
        )
        return c.json(updated)
      },
    )
    .post('/batches/:id/items/:itemId/requeue', (c) => {
      const updated = ctx.workspaces.requeueItem(c.req.param('id'), c.req.param('itemId'))
      return c.json(updated)
    })
    .post('/batches/:id/retry-failed', (c) => {
      const count = ctx.workspaces.requeueFailedItems(c.req.param('id'))
      return c.json({ requeued: count })
    })
    .post('/batches/:id/start', (c) => {
      const batchId = c.req.param('id')
      if (!ctx.workspaces.getBatch(batchId)) return c.json({ error: 'Batch not found' }, 404)
      void ctx.runner.startBatch(batchId).catch(() => {
        // Errors are emitted via SSE / persisted per-item
      })
      return c.json({ ok: true, running: true })
    })
    .post('/batches/:id/pause', (c) => {
      const paused = ctx.runner.pauseBatch(c.req.param('id'))
      return c.json({ ok: true, paused })
    })
    .get('/batches/:id/events', (c) => {
      const batchId = c.req.param('id')
      return streamSSE(c, async (stream) => {
        if (c.req.raw.signal.aborted) return
        let closed = false
        let unsub: (() => void) | null = null
        let resolveWait: (() => void) | null = null
        const cleanup = () => {
          if (closed) return
          closed = true
          unsub?.()
          unsub = null
          resolveWait?.()
        }
        unsub = ctx.runner.subscribe(batchId, (evt) => {
          if (closed) return
          void stream.writeSSE({ event: evt.type, data: JSON.stringify(evt) }).catch(cleanup)
        })
        await stream.writeSSE({
          event: 'connected',
          data: JSON.stringify({
            batchId,
            running: ctx.runner.isRunning(batchId),
            activeStreams: ctx.runner.getActiveStreams(batchId),
          }),
        })
        if (c.req.raw.signal.aborted) {
          cleanup()
          return
        }
        await new Promise<void>((resolve) => {
          resolveWait = resolve
          stream.onAbort(cleanup)
        })
      })
    })
    .post(
      '/batches/:id/export',
      zValidator(
        'json',
        z.object({
          outputPath: z.string().min(1),
          format: z.enum(['zip', 'dir']).optional(),
          useAdoptedVersions: z.boolean().optional(),
          captionExt: z.enum(['.txt', '.caption']).optional(),
        }),
      ),
      (c) => {
        const result = exportDataset(ctx.db, {
          batchId: c.req.param('id'),
          ...c.req.valid('json'),
        })
        return c.json(result)
      },
    )
    .get('/batches/:id/export.zip', (c) => {
      const batch = ctx.workspaces.getBatch(c.req.param('id'))
      if (!batch) return c.json({ error: 'Batch not found' }, 404)
      const useAdopted = c.req.query('adopted') !== '0'
      const tmpZip = path.join(os.tmpdir(), `dsf-export-${batch.id}-${Date.now()}.zip`)
      try {
        exportDataset(ctx.db, {
          batchId: batch.id,
          outputPath: tmpZip,
          format: 'zip',
          useAdoptedVersions: useAdopted,
        })
        const bytes = fs.readFileSync(tmpZip)
        return new Response(bytes, {
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${sanitizeDownloadName(batch.tag, batch.id)}.zip"; filename*=UTF-8''${encodeURIComponent(`${batch.tag}.zip`)}`,
          },
        })
      } finally {
        if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip)
      }
    })

    // ================= Evaluation (3-point scale) =================
    .get('/workspaces/:id/eval', (c) => {
      return c.json(ctx.evalService.getSummary(c.req.param('id')))
    })
    .put(
      '/workspaces/:id/eval/config',
      zValidator(
        'json',
        z.object({
          endpointId: z.string().nullable().optional(),
          dimensions: z.array(EvalDimensionSchema).min(1).optional(),
          batchIds: z.array(z.string()).optional(),
          lowScoreThreshold: z.number().min(1).max(3).optional(),
          flagAnyOnePoint: z.boolean().optional(),
        }),
      ),
      (c) => {
        const updated = ctx.evalService.updateConfig(c.req.param('id'), c.req.valid('json'))
        return c.json(updated)
      },
    )
    .post(
      '/workspaces/:id/eval/run',
      zValidator('json', z.object({ rescoreAll: z.boolean().optional() }).optional()),
      async (c) => {
        const body = c.req.valid('json')
        const result = await ctx.evalService.runEvaluation(c.req.param('id'), {
          rescoreAll: body?.rescoreAll ?? false,
          signal: c.req.raw.signal,
        })
        return c.json(result)
      },
    )
    .put(
      '/workspaces/:id/eval/reviews',
      zValidator(
        'json',
        z.object({
          relPath: z.string().min(1),
          reviewed: z.boolean().optional(),
          adoptedBatchId: z.string().nullable().optional(),
          note: z.string().optional(),
        }),
      ),
      (c) => {
        const { relPath, ...patch } = c.req.valid('json')
        ctx.evalService.upsertReview(c.req.param('id'), relPath, patch)
        return c.json({ ok: true })
      },
    )
    .delete('/workspaces/:id/eval', (c) => {
      ctx.evalService.clearResults(c.req.param('id'))
      return c.json({ ok: true })
    })
    .get('/workspaces/:id/eval/report.csv', (c) => {
      const csv = ctx.evalService.exportReportCsv(c.req.param('id'))
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="eval-report.csv"',
        },
      })
    })

  return api
}

export type AppType = ReturnType<typeof createApiRoutes>

export function createApp(
  ctx: CoreContext,
  options?: { staticDir?: string; deps?: ServerDeps },
): Hono {
  const app = new Hono()

  app.use(
    '/api/*',
    cors({
      origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )

  app.onError((err, c) => {
    const safeMsg = redactSecrets(
      err.message || 'Internal Server Error',
      ctx.secrets.listAllValues(),
    )
    return c.json({ error: safeMsg }, 500)
  })

  app.route('/api', createApiRoutes(ctx, options?.deps))

  const staticDir = options?.staticDir
  if (staticDir && fs.existsSync(staticDir)) {
    const absStatic = path.resolve(staticDir)
    app.get('*', (c) => {
      const reqPath = c.req.path === '/' ? '/index.html' : c.req.path
      const candidate = path.resolve(absStatic, `.${reqPath}`)
      if (
        (candidate === absStatic || candidate.startsWith(`${absStatic}${path.sep}`)) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        return new Response(fs.readFileSync(candidate), {
          headers: { 'Content-Type': getMime(candidate) },
        })
      }
      const indexHtml = path.join(absStatic, 'index.html')
      if (fs.existsSync(indexHtml)) {
        return new Response(fs.readFileSync(indexHtml), {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      return c.notFound()
    })
  }

  return app
}
