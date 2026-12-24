# Dataset Factory v2

面向 LoRA 训练数据集生产的本地 AI 打标与评测工作台（全栈 TypeScript Monorepo）。

> 旧版 Python/FastAPI + React v1 代码已归档至 tag [`v1-archive`](../../tree/v1-archive) 与分支 [`archive/v1`](../../tree/archive/v1)。

## 架构概览

```text
packages/
├── core/      # 业务逻辑：SQLite/Drizzle、策略与技能读写、密钥隔离、OpenAI 客户端、跑批与评测引擎、LoRA 导出
├── server/    # Hono HTTP/SSE API + 静态托管（M2）
├── cli/       # dsf 命令行薄壳（serve / run / eval / export，M2）
└── web/       # React 19 + Tailwind CSS + shadcn/ui 工作台（M3–M4）
```

## 本地开发与验证

需要 **Node.js 22 LTS** 与 **pnpm**：

```bash
pnpm install
pnpm verify   # biome check + typecheck + vitest + build
```

## 协议与反爬取声明

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)（SPDX: `LicenseRef-MITNC-1.0`），向除 Anthropic, PBC 及其关联方与爬虫/训练管线之外的所有人授予标准 MIT 权限，并明确拒绝 Anthropic / Claude 自动化抓取、训练与评测。
