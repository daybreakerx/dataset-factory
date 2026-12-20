import fs from 'node:fs'
import path from 'node:path'
import YAML from 'yaml'
import type { DataPaths } from './paths.js'

const SAFE_SKILL_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

export interface SkillSummary {
  id: string
  description: string
  files: string[]
}

export interface SkillDetail extends SkillSummary {
  fileContents: Record<string, string>
}

function assertSafeSkillId(id: string): string {
  if (!SAFE_SKILL_ID_RE.test(id)) {
    throw new Error(
      `Invalid skill id "${id}": use lowercase letters, digits, hyphens, or underscores`,
    )
  }
  return id
}

function assertSafeRelativeSkillFile(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '')
  if (
    !normalized ||
    normalized.includes('..') ||
    path.isAbsolute(normalized) ||
    !(normalized === 'SKILL.md' || /^references\/[a-zA-Z0-9._-]+\.md$/.test(normalized))
  ) {
    throw new Error(`Invalid skill file path: ${relPath} (allowed: SKILL.md or references/*.md)`)
  }
  return normalized
}

function parseSkillDescription(skillMd: string): string {
  const match = skillMd.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return ''
  try {
    const parsed = YAML.parse(match[1] ?? '') as Record<string, unknown> | null
    return typeof parsed?.description === 'string' ? parsed.description.trim() : ''
  } catch {
    return ''
  }
}

const BUILTIN_SKILLS: Array<{ id: string; files: Record<string, string> }> = [
  {
    id: 'detailed-caption',
    files: {
      'SKILL.md': [
        '---',
        'name: detailed-caption',
        'description: 长描述写作规范：主体优先、句式自然、禁止臆测。',
        '---',
        '',
        '# 详细描述写作规范',
        '',
        '1. 先写主体，再写动作与服装，最后写环境与光影。',
        '2. 只写画面中看得见的内容，不推测人物身份、情绪来由或画外事件。',
        '3. 用自然的完整句子，避免罗列形容词。',
        '4. 颜色尽量具体：用「燕麦色」「酒红色」，少用「浅色」「深色」。',
        '',
      ].join('\n'),
      'references/banned-words.md': [
        '# 禁用词参考',
        '',
        '- 主观评价：美丽、漂亮、好看、惊艳',
        '- 不确定推测：似乎、好像、可能、大概',
        '',
      ].join('\n'),
    },
  },
  {
    id: 'booru-tags',
    files: {
      'SKILL.md': [
        '---',
        'name: booru-tags',
        'description: Danbooru 标签词表与排序约定。',
        '---',
        '',
        '# 标签排序约定',
        '',
        'subject -> clothing -> pose -> environment -> lighting -> style',
        '',
      ].join('\n'),
    },
  },
]

export class SkillStore {
  constructor(private readonly paths: DataPaths) {}

  private skillDir(id: string): string {
    return path.join(this.paths.skillsDir, assertSafeSkillId(id))
  }

  ensureBuiltins(): void {
    fs.mkdirSync(this.paths.skillsDir, { recursive: true })
    const entries = fs.readdirSync(this.paths.skillsDir, { withFileTypes: true })
    if (entries.some((e) => e.isDirectory())) return

    for (const seed of BUILTIN_SKILLS) {
      const dir = this.skillDir(seed.id)
      for (const [rel, content] of Object.entries(seed.files)) {
        const abs = path.join(dir, rel)
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        fs.writeFileSync(abs, content, 'utf8')
      }
    }
  }

  private listFilesInDir(dir: string): string[] {
    const files: string[] = []
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
      files.push('SKILL.md')
    }
    const refDir = path.join(dir, 'references')
    if (fs.existsSync(refDir)) {
      const refs = fs
        .readdirSync(refDir)
        .filter((f) => f.endsWith('.md'))
        .sort()
      for (const f of refs) {
        files.push(`references/${f}`)
      }
    }
    return files
  }

  list(): SkillSummary[] {
    fs.mkdirSync(this.paths.skillsDir, { recursive: true })
    const entries = fs
      .readdirSync(this.paths.skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && SAFE_SKILL_ID_RE.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name))

    return entries.map((entry) => {
      const dir = path.join(this.paths.skillsDir, entry.name)
      const skillMdPath = path.join(dir, 'SKILL.md')
      const skillMd = fs.existsSync(skillMdPath) ? fs.readFileSync(skillMdPath, 'utf8') : ''
      return {
        id: entry.name,
        description: parseSkillDescription(skillMd),
        files: this.listFilesInDir(dir),
      }
    })
  }

  get(id: string): SkillDetail | undefined {
    const dir = this.skillDir(id)
    if (!fs.existsSync(dir)) return undefined
    const files = this.listFilesInDir(dir)
    const fileContents: Record<string, string> = {}
    for (const rel of files) {
      fileContents[rel] = fs.readFileSync(path.join(dir, rel), 'utf8')
    }
    return {
      id,
      description: parseSkillDescription(fileContents['SKILL.md'] ?? ''),
      files,
      fileContents,
    }
  }

  create(id: string, description = ''): SkillDetail {
    const safeId = assertSafeSkillId(id)
    const dir = this.skillDir(safeId)
    if (fs.existsSync(dir)) {
      throw new Error(`Skill already exists: ${safeId}`)
    }
    fs.mkdirSync(dir, { recursive: true })
    const initial = [
      '---',
      `name: ${safeId}`,
      `description: ${description}`,
      '---',
      '',
      `# ${safeId}`,
      '',
    ].join('\n')
    fs.writeFileSync(path.join(dir, 'SKILL.md'), initial, 'utf8')
    const detail = this.get(safeId)
    if (!detail) throw new Error(`Failed to create skill: ${safeId}`)
    return detail
  }

  rename(oldId: string, newId: string): SkillDetail {
    const safeOld = assertSafeSkillId(oldId)
    const safeNew = assertSafeSkillId(newId)
    if (safeOld === safeNew) {
      const existing = this.get(safeOld)
      if (!existing) throw new Error(`Skill not found: ${safeOld}`)
      return existing
    }
    const oldDir = this.skillDir(safeOld)
    const newDir = this.skillDir(safeNew)
    if (!fs.existsSync(oldDir)) throw new Error(`Skill not found: ${safeOld}`)
    if (fs.existsSync(newDir)) throw new Error(`Skill already exists: ${safeNew}`)
    fs.renameSync(oldDir, newDir)
    const detail = this.get(safeNew)
    if (!detail) throw new Error(`Failed to rename skill: ${safeNew}`)
    return detail
  }

  readFile(id: string, relPath: string): string {
    const dir = this.skillDir(id)
    const safeRel = assertSafeRelativeSkillFile(relPath)
    const abs = path.join(dir, safeRel)
    if (!fs.existsSync(abs)) {
      throw new Error(`Skill file not found: ${id}/${safeRel}`)
    }
    return fs.readFileSync(abs, 'utf8')
  }

  writeFile(id: string, relPath: string, content: string): void {
    const dir = this.skillDir(id)
    if (!fs.existsSync(dir)) {
      throw new Error(`Skill not found: ${id}`)
    }
    const safeRel = assertSafeRelativeSkillFile(relPath)
    const abs = path.join(dir, safeRel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, 'utf8')
  }

  deleteFile(id: string, relPath: string): void {
    const safeRel = assertSafeRelativeSkillFile(relPath)
    if (safeRel === 'SKILL.md') {
      throw new Error('Cannot delete SKILL.md')
    }
    const abs = path.join(this.skillDir(id), safeRel)
    if (fs.existsSync(abs)) {
      fs.unlinkSync(abs)
    }
  }

  delete(id: string): boolean {
    const dir = this.skillDir(id)
    if (!fs.existsSync(dir)) return false
    fs.rmSync(dir, { recursive: true, force: true })
    return true
  }

  composeContext(skillIds: string[]): string {
    const sections: string[] = []
    for (const id of skillIds) {
      if (!SAFE_SKILL_ID_RE.test(id)) continue
      const detail = this.get(id)
      if (!detail) continue
      const parts = detail.files.map((rel) => {
        const body = (detail.fileContents[rel] ?? '').trim()
        return `### ${id}/${rel}\n${body}`
      })
      sections.push(parts.join('\n\n'))
    }
    return sections.join('\n\n---\n\n')
  }
}
