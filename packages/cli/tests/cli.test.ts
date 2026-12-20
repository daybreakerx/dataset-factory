import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCoreContext } from '@dataset-factory/core'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildCli } from '../src/index.js'

describe('dsf CLI', () => {
  let tmpData: string
  let tmpImages: string
  let tmpOut: string

  beforeEach(async () => {
    tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-cli-data-'))
    tmpImages = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-cli-imgs-'))
    tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'dsf-v2-cli-out-'))

    await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 20, g: 180, b: 120 } },
    })
      .png()
      .toFile(path.join(tmpImages, 'sample.png'))
  })

  afterEach(() => {
    fs.rmSync(tmpData, { recursive: true, force: true })
    fs.rmSync(tmpImages, { recursive: true, force: true })
    fs.rmSync(tmpOut, { recursive: true, force: true })
  })

  it('registers the 4 focused commands (serve, run, eval, export)', () => {
    const cli = buildCli()
    const names = cli.commands.map((c) => c.name())
    expect(names).toEqual(['serve', 'run', 'eval', 'export'])
  })

  it('exports a labeled batch to a flat LoRA directory via dsf export', async () => {
    const ctx = createCoreContext(tmpData)
    const ws = ctx.workspaces.createWorkspace({ rootPath: tmpImages })
    const batch = ctx.workspaces.createBatch({
      workspaceId: ws.id,
      name: 'CLI导出测试',
      strategyId: 'detailed-caption',
    })
    const item = ctx.workspaces.listBatchItems(batch.id)[0]
    if (!item) throw new Error('expected scanned item')
    ctx.workspaces.updateItemCaption(batch.id, item.id, 'cli exported caption')
    ctx.close()

    const cli = buildCli()
    await cli.parseAsync([
      'node',
      'dsf',
      'export',
      '--batch',
      batch.id,
      '--out',
      tmpOut,
      '--format',
      'dir',
      '--data-dir',
      tmpData,
    ])

    expect(fs.readFileSync(path.join(tmpOut, 'sample.txt'), 'utf8')).toBe('cli exported caption')
    expect(fs.existsSync(path.join(tmpOut, 'sample.png'))).toBe(true)
  })
})
