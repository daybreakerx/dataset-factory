#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCoreContext, exportDataset } from '@dataset-factory/core'
import { startServer } from '@dataset-factory/server'
import { Command } from 'commander'

function resolveDefaultStaticDir(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const candidate = path.resolve(here, '../../web/dist')
  return fs.existsSync(candidate) ? candidate : undefined
}

export function buildCli(): Command {
  const program = new Command()
  program
    .name('dsf')
    .description('Dataset Factory v2 — 本地 LoRA AI 打标与评测工作台 CLI')
    .version('2.0.0-alpha.1')

  program
    .command('serve')
    .description('启动本地 Web 工作台与 API 服务')
    .option('-p, --port <port>', '监听端口', '5731')
    .option('-H, --host <host>', '监听地址', '127.0.0.1')
    .option('--data-dir <dir>', '自定义数据目录（默认 ~/.dataset-factory）')
    .option('--static-dir <dir>', '自定义前端静态构建目录')
    .action(async (opts: { port: string; host: string; dataDir?: string; staticDir?: string }) => {
      const port = Number.parseInt(opts.port, 10)
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid port: ${opts.port}`)
      }
      const running = await startServer({
        host: opts.host,
        port,
        dataDir: opts.dataDir,
        staticDir: opts.staticDir ?? resolveDefaultStaticDir(),
      })
      console.log(`Dataset Factory v2 running at ${running.url}`)
      console.log(`Data directory: ${running.ctx.paths.root}`)

      let closing = false
      const shutdown = async () => {
        if (closing) return
        closing = true
        try {
          await running.close()
        } finally {
          process.exit(0)
        }
      }
      process.on('SIGINT', shutdown)
      process.on('SIGTERM', shutdown)
    })

  program
    .command('run')
    .description('对指定本地图片文件夹执行批量并发打标')
    .requiredOption('-d, --dir <path>', '本地图片文件夹路径')
    .requiredOption('-s, --strategy <id>', '策略 ID（如 detailed-caption）')
    .option('-b, --batch <name>', '批次名称', '默认批次')
    .option('--data-dir <dir>', '自定义数据目录')
    .action(async (opts: { dir: string; strategy: string; batch: string; dataDir?: string }) => {
      const ctx = createCoreContext(opts.dataDir)
      try {
        const ws = ctx.workspaces.createWorkspace({ rootPath: opts.dir })
        const existingBatches = ctx.workspaces.listBatches(ws.id)
        const target =
          existingBatches.find((b) => b.name === opts.batch) ??
          ctx.workspaces.createBatch({
            workspaceId: ws.id,
            name: opts.batch,
            strategyId: opts.strategy,
          })

        const unsub = ctx.runner.subscribe(target.id, (evt) => {
          if (evt.type === 'item_done') {
            console.log(`[DONE] ${evt.relPath} (${evt.durationMs}ms)`)
          } else if (evt.type === 'item_failed') {
            console.error(`[FAIL] ${evt.relPath}: ${evt.error}`)
          }
        })

        await ctx.runner.startBatch(target.id)
        unsub()

        const finalBatch = ctx.workspaces.getBatch(target.id)
        console.log(
          `完成：${finalBatch?.stats.done ?? 0}/${finalBatch?.stats.valid ?? 0}，失败：${finalBatch?.stats.failed ?? 0}（Batch ID: ${target.id}）`,
        )
      } finally {
        ctx.close()
      }
    })

  program
    .command('eval')
    .description('对工作区已打标批次执行 3 分制自动评测并输出汇总')
    .requiredOption('-d, --dir <path>', '工作区文件夹路径')
    .option('--rescore', '清空已有评分并全部重新评测', false)
    .option('--data-dir <dir>', '自定义数据目录')
    .action(async (opts: { dir: string; rescore: boolean; dataDir?: string }) => {
      const ctx = createCoreContext(opts.dataDir)
      try {
        const ws = ctx.workspaces.createWorkspace({ rootPath: opts.dir })
        const res = await ctx.evalService.runEvaluation(ws.id, {
          rescoreAll: opts.rescore,
          onProgress: (p) => {
            console.log(`[EVAL ${p.completed}/${p.total}] ${p.relPath}`)
          },
        })
        const summary = ctx.evalService.getSummary(ws.id)
        console.log(`评测完成：新增 ${res.scored}，跳过 ${res.skipped}，失败 ${res.failed}`)
        for (const b of summary.batches) {
          console.log(
            `  - ${b.batchName}: 均分 ${b.avgScore.toFixed(2)}/3.00 | 1分硬伤 ${b.onePointCount} | 已评 ${b.scoredCount}`,
          )
        }
        console.log(`待复查低分图片：${summary.pendingReviewCount} / ${summary.totalItems}`)
      } finally {
        ctx.close()
      }
    })

  program
    .command('export')
    .description('将指定批次导出为 LoRA 训练包（目录或 ZIP）')
    .requiredOption('-b, --batch <id>', '批次 ID')
    .requiredOption('-o, --out <path>', '输出目录或 .zip 路径')
    .option('-f, --format <format>', '导出格式（zip 或 dir）')
    .option('--no-adopted', '不使用评测中已采用的版本覆盖')
    .option('--data-dir <dir>', '自定义数据目录')
    .action(
      (opts: {
        batch: string
        out: string
        format?: 'zip' | 'dir'
        adopted: boolean
        dataDir?: string
      }) => {
        const ctx = createCoreContext(opts.dataDir)
        try {
          const result = exportDataset(ctx.db, {
            batchId: opts.batch,
            outputPath: opts.out,
            format: opts.format,
            useAdoptedVersions: opts.adopted,
          })
          console.log(
            `已导出 ${result.exportedCount} 条至 ${result.outputPath}（采用版本覆盖 ${result.adoptedOverrideCount} 条，跳过 ${result.skippedCount} 条）`,
          )
        } finally {
          ctx.close()
        }
      },
    )

  return program
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))

if (isMain) {
  buildCli()
    .parseAsync(process.argv)
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    })
}
