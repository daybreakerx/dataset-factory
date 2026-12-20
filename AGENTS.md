# AGENTS.md

## 项目定位

- **Dataset Factory v2**：面向 LoRA 训练数据集生产的本地 AI 打标与评测工作台，采用全栈 TypeScript Monorepo（Node 22 LTS + pnpm workspaces + Hono + SQLite/Drizzle + React 19 + Tailwind + shadcn/ui）。
- 旧版 v1 已封存至 tag `v1-archive` 与分支 `archive/v1`，v2 从零构建，不背负旧版迁移与兼容包袱。

## 工程红线

1. **原素材只读**：工作区原地只读引用本地文件夹，绝不复制、移动或修改用户原始素材；缩略图仅懒生成在数据目录 `cache/thumbs/` 下。
2. **密钥零泄露**：API Key 仅保存在本机 `secrets.json`（权限 `0600`），绝不写入 `data.db`、不回显给前端、不写进日志与导出包。
3. **3 分制评测口径**：单维度打分为整数 `1 / 2 / 3`，单图按权重算综合均分（`1.0 – 3.0`），默认低分线 `2.0`，且支持「任一启用维度得 1 分直通待复查」。
4. **测试隔离**：所有单元与端到端测试必须使用临时目录作为 `DATASET_FACTORY_HOME`，严禁触碰开发机真实 `~/.dataset-factory/`。
5. **门禁全绿**：提交前运行 `pnpm verify`（`biome check` + `tsc --noEmit` + `vitest` + `build`）确认零警告通过。
