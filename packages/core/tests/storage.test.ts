import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type CoreContext, createCoreContext, redactSecrets } from '../src/index.js'

describe('core storage (secrets, endpoints, strategies, skills, sessions)', () => {
  let tmpDir: string
  let ctx: CoreContext

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-storage-'))
    ctx = createCoreContext(tmpDir)
  })

  afterEach(() => {
    ctx.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('isolates API keys in secrets.json and never exposes them in SQLite or public DTOs', () => {
    const ep = ctx.endpoints.create({
      name: 'SiliconFlow',
      baseUrl: 'https://api.siliconflow.cn/v1/',
      model: 'Qwen3.5-4B',
      apiKey: 'sk-super-secret-value-123456',
    })

    expect(ep.hasApiKey).toBe(true)
    expect(ep.isDefault).toBe(true)
    expect(ep.baseUrl).toBe('https://api.siliconflow.cn/v1')
    expect('apiKey' in ep).toBe(false)
    expect(ctx.secrets.get(ep.id)).toBe('sk-super-secret-value-123456')

    // Ensure SQLite file does not contain plaintext secret
    const dbBytes = fs.readFileSync(ctx.paths.dbFile)
    expect(dbBytes.includes(Buffer.from('sk-super-secret-value-123456'))).toBe(false)

    // Ensure redaction works
    const msg = '401 Unauthorized for key sk-super-secret-value-123456'
    expect(redactSecrets(msg, ctx.secrets.listAllValues())).toBe(
      '401 Unauthorized for key [REDACTED]',
    )

    // Deleting default endpoint promotes the remaining endpoint
    const ep2 = ctx.endpoints.create({
      name: 'Local vLLM',
      baseUrl: 'http://127.0.0.1:8001/v1',
      model: 'Qwen2.5-VL-7B',
    })
    expect(ep2.isDefault).toBe(false)
    ctx.endpoints.delete(ep.id)
    expect(ctx.secrets.has(ep.id)).toBe(false)
    expect(ctx.endpoints.get(ep2.id)?.isDefault).toBe(true)
  })

  it('seeds builtin strategies and supports save, duplicate, delete, and frontmatter roundtrip', () => {
    const initial = ctx.strategies.list()
    expect(initial.length).toBeGreaterThanOrEqual(2)

    const saved = ctx.strategies.save({
      name: '夜景氛围',
      description: '强调霓虹光影与情绪',
      endpointId: null,
      skillIds: ['detailed-caption'],
      body: '描述夜景主光源与倒影。\n两到四句。',
    })

    const reloaded = ctx.strategies.get(saved.id)
    expect(reloaded?.name).toBe('夜景氛围')
    expect(reloaded?.skillIds).toEqual(['detailed-caption'])
    expect(reloaded?.body).toContain('描述夜景主光源与倒影。')

    const copy = ctx.strategies.duplicate(saved.id)
    expect(copy.id).not.toBe(saved.id)
    expect(copy.name).toBe('夜景氛围（副本）')

    expect(ctx.strategies.delete(copy.id)).toBe(true)
    expect(ctx.strategies.get(copy.id)).toBeUndefined()
  })

  it('manages multi-file skill packages safely and composes prompt context', () => {
    const created = ctx.skills.create('lens-terms', '常用摄影术语表')
    expect(created.files).toEqual(['SKILL.md'])

    ctx.skills.writeFile('lens-terms', 'references/focal.md', '# 焦段\n- 35mm 人文\n- 85mm 人像\n')
    expect(ctx.skills.readFile('lens-terms', 'references/focal.md')).toContain('35mm')

    // Forbid deleting SKILL.md or path traversal
    expect(() => ctx.skills.deleteFile('lens-terms', 'SKILL.md')).toThrow()
    expect(() => ctx.skills.readFile('lens-terms', '../secrets.json')).toThrow()

    const contextText = ctx.skills.composeContext(['lens-terms'])
    expect(contextText).toContain('lens-terms/SKILL.md')
    expect(contextText).toContain('lens-terms/references/focal.md')

    // Rename skill
    const renamed = ctx.skills.rename('lens-terms', 'camera-terms')
    expect(renamed.id).toBe('camera-terms')
    expect(ctx.skills.get('lens-terms')).toBeUndefined()

    ctx.skills.deleteFile('camera-terms', 'references/focal.md')
    expect(ctx.skills.get('camera-terms')?.files).toEqual(['SKILL.md'])
  })

  it('persists trial chat sessions and local image attachments cleanly', () => {
    const session = ctx.sessions.getLatestOrCreate('detailed-caption')
    const relImg = ctx.sessions.saveAttachment(session.id, 'sample.png', Buffer.from([1, 2, 3]))
    const absImg = ctx.sessions.resolveAttachmentPath(relImg)
    expect(fs.existsSync(absImg)).toBe(true)

    ctx.sessions.appendMessage({
      sessionId: session.id,
      role: 'user',
      content: '重点写服装材质',
      imageRelPath: relImg,
    })
    const aiMsg = ctx.sessions.appendMessage({
      sessionId: session.id,
      role: 'assistant',
      content: '深炭灰色羊毛风衣...',
      modelUsed: 'Qwen3.5-4B',
      durationMs: 1200,
      suggestedRule: '重点描述服装材质与具体颜色',
    })
    ctx.sessions.markRuleApplied(aiMsg.id)

    const loaded = ctx.sessions.getWithMessages(session.id)
    expect(loaded?.messages).toHaveLength(2)
    expect(loaded?.messages[1]?.ruleApplied).toBe(true)

    ctx.sessions.delete(session.id)
    expect(fs.existsSync(absImg)).toBe(false)
  })
})
