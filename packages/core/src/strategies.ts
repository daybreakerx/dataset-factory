import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import YAML from 'yaml'
import { z } from 'zod'
import type { DataPaths } from './paths.js'

export const StrategyMetaSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/, '策略 ID 只能包含字母、数字、下划线和连字符'),
  name: z.string().trim().min(1, '策略名称不能为空'),
  description: z.string().default(''),
  endpointId: z.string().nullable().default(null),
  skillIds: z.array(z.string()).default([]),
  updatedAt: z.string(),
})

export const StrategySchema = StrategyMetaSchema.extend({
  body: z.string(),
})

export type Strategy = z.infer<typeof StrategySchema>

export interface SaveStrategyInput {
  id?: string
  name: string
  description?: string
  endpointId?: string | null
  skillIds?: string[]
  body: string
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/

function assertSafeId(id: string): string {
  if (!SAFE_ID_RE.test(id)) {
    throw new Error(`Invalid strategy id: ${id}`)
  }
  return id
}

function parseMarkdownStrategy(raw: string, fallbackId: string): Strategy {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) {
    return StrategySchema.parse({
      id: fallbackId,
      name: fallbackId,
      description: '',
      endpointId: null,
      skillIds: [],
      updatedAt: new Date().toISOString(),
      body: raw.trim(),
    })
  }
  const frontmatterRaw = match[1] ?? ''
  const body = (match[2] ?? '').replace(/^\r?\n/, '')
  const parsedYaml = (YAML.parse(frontmatterRaw) ?? {}) as Record<string, unknown>
  return StrategySchema.parse({
    id: typeof parsedYaml.id === 'string' ? parsedYaml.id : fallbackId,
    name: typeof parsedYaml.name === 'string' ? parsedYaml.name : fallbackId,
    description: typeof parsedYaml.description === 'string' ? parsedYaml.description : '',
    endpointId: typeof parsedYaml.endpointId === 'string' ? parsedYaml.endpointId : null,
    skillIds: Array.isArray(parsedYaml.skillIds)
      ? parsedYaml.skillIds.filter((x): x is string => typeof x === 'string')
      : [],
    updatedAt:
      typeof parsedYaml.updatedAt === 'string' ? parsedYaml.updatedAt : new Date().toISOString(),
    body,
  })
}

function serializeMarkdownStrategy(strategy: Strategy): string {
  const fm = YAML.stringify({
    id: strategy.id,
    name: strategy.name,
    description: strategy.description,
    endpointId: strategy.endpointId,
    skillIds: strategy.skillIds,
    updatedAt: strategy.updatedAt,
  }).trimEnd()
  const normalizedBody = strategy.body.replace(/\r\n/g, '\n')
  return `---\n${fm}\n---\n\n${normalizedBody}${normalizedBody.endsWith('\n') ? '' : '\n'}`
}

const DEFAULT_STRATEGIES: Array<Omit<Strategy, 'updatedAt'>> = [
  {
    id: 'detailed-caption',
    name: '详细自然描述',
    description: '适合人像与场景 LoRA：三到五句自然连贯的话，覆盖主体、动作、服装、构图与光影。',
    endpointId: null,
    skillIds: ['detailed-caption'],
    body: [
      '请为这张图片写一段用于 LoRA 训练的画面描述。',
      '',
      '要求：',
      '- 客观描述画面中可见的内容，不臆测画外信息；',
      '- 覆盖主体、动作、服装、构图、光影与画面风格；',
      '- 用三到五句自然连贯的话书写，不分点、不加标题。',
    ].join('\n'),
  },
  {
    id: 'booru-tags',
    name: '英文标签短句',
    description: '逗号分隔的 Danbooru 风格英文标签，适合二次元或插画训练。',
    endpointId: null,
    skillIds: ['booru-tags'],
    body: [
      'Describe the image as comma-separated booru-style English tags.',
      'Order: subject, clothing, pose, environment, lighting, style.',
      'Output tags only, no explanations.',
    ].join('\n'),
  },
]

export class StrategyStore {
  constructor(private readonly paths: DataPaths) {}

  private filePath(id: string): string {
    return path.join(this.paths.strategiesDir, `${assertSafeId(id)}.md`)
  }

  ensureBuiltins(): void {
    fs.mkdirSync(this.paths.strategiesDir, { recursive: true })
    const existing = fs.readdirSync(this.paths.strategiesDir).filter((name) => name.endsWith('.md'))
    if (existing.length > 0) return

    const now = new Date().toISOString()
    for (const seed of DEFAULT_STRATEGIES) {
      const strategy: Strategy = { ...seed, updatedAt: now }
      fs.writeFileSync(this.filePath(strategy.id), serializeMarkdownStrategy(strategy), 'utf8')
    }
  }

  list(): Strategy[] {
    fs.mkdirSync(this.paths.strategiesDir, { recursive: true })
    const files = fs
      .readdirSync(this.paths.strategiesDir)
      .filter((name) => name.endsWith('.md'))
      .sort()
    const items: Strategy[] = []
    for (const file of files) {
      const id = file.slice(0, -3)
      if (!SAFE_ID_RE.test(id)) continue
      const raw = fs.readFileSync(path.join(this.paths.strategiesDir, file), 'utf8')
      items.push(parseMarkdownStrategy(raw, id))
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  get(id: string): Strategy | undefined {
    const file = this.filePath(id)
    if (!fs.existsSync(file)) return undefined
    return parseMarkdownStrategy(fs.readFileSync(file, 'utf8'), id)
  }

  save(input: SaveStrategyInput): Strategy {
    fs.mkdirSync(this.paths.strategiesDir, { recursive: true })
    const id = input.id ? assertSafeId(input.id) : `strat_${crypto.randomBytes(5).toString('hex')}`
    const existing = this.get(id)
    const strategy = StrategySchema.parse({
      id,
      name: input.name,
      description: input.description ?? existing?.description ?? '',
      endpointId:
        input.endpointId === undefined ? (existing?.endpointId ?? null) : input.endpointId,
      skillIds: input.skillIds ?? existing?.skillIds ?? [],
      updatedAt: new Date().toISOString(),
      body: input.body,
    })
    const target = this.filePath(id)
    const tmp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`
    fs.writeFileSync(tmp, serializeMarkdownStrategy(strategy), 'utf8')
    fs.renameSync(tmp, target)
    return strategy
  }

  duplicate(id: string): Strategy {
    const source = this.get(id)
    if (!source) {
      throw new Error(`Strategy not found: ${id}`)
    }
    return this.save({
      name: `${source.name}（副本）`,
      description: source.description,
      endpointId: source.endpointId,
      skillIds: [...source.skillIds],
      body: source.body,
    })
  }

  delete(id: string): boolean {
    const file = this.filePath(id)
    if (!fs.existsSync(file)) return false
    fs.unlinkSync(file)
    return true
  }

  removeSkillReference(skillId: string): void {
    for (const s of this.list()) {
      if (s.skillIds.includes(skillId)) {
        this.save({
          ...s,
          skillIds: s.skillIds.filter((x) => x !== skillId),
        })
      }
    }
  }

  renameSkillReference(oldSkillId: string, newSkillId: string): void {
    for (const s of this.list()) {
      if (s.skillIds.includes(oldSkillId)) {
        this.save({
          ...s,
          skillIds: s.skillIds.map((x) => (x === oldSkillId ? newSkillId : x)),
        })
      }
    }
  }
}
