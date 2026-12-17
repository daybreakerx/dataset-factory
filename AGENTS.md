# AGENTS.md

## 项目定位与入口

- **Dataset Factory** 是面向 LoRA 训练数据集生产的本地 AI 打标流水线工具：支持图片与视频素材导入、批量打标、对话试标、评测打分与打包导出，提供对等的 Web 界面（React 19 + Vite + TypeScript + Tailwind CSS + shadcn/ui）与 CLI（Python 3.12 + FastAPI + Typer `dsf`）。
- **代码即事实源**：本项目不维护独立的设计稿平台或重型开发过程文档，设计与实现以当前代码、契约和配置为准：
  - `task.md`：当前仓库状态快照与待办事项（**开始工作前先看**）。
  - `README.md` / `docs/cli.md`：项目说明与命令行使用手册。
  - `backend/openapi.json` → `frontend/src/api-types.gen.ts`：前后端 HTTP 接口契约唯一源。
  - `frontend/tokens.json` → `frontend/tokens.css`：前端设计令牌唯一源。
  - `frontend/README.md`：前端目录分层与 Tailwind 映射约定。

## 目录结构

```text
.
├── backend/       # Python 核心库、FastAPI 服务与 dsf CLI（uv 管理）
├── frontend/      # React + Vite + TypeScript Web 界面
├── e2e/           # Playwright 跨前后端端到端测试
├── scripts/       # 本地统一门禁脚本（verify.ps1 / verify.sh / verify-steps.txt）
├── docs/          # 用户文档（cli.md）与展示截图
└── .github/       # GitHub Actions CI（test / frontend / e2e）
```

## 不可妥协的工程红线

- **用户数据与资产保护**：
  - 不动用户的原始素材；复制导入时原始来源始终保持不变，工作目录内所有破坏性删除（删工作目录、删批次、清理运行记录等）必须明确告知影响并二次确认。
  - 工具运行数据默认保存在 `~/.dataset_factory/`（可通过环境变量 `DATASET_FACTORY_HOME` 覆盖）。
- **密钥与隐私安全**：
  - 端点密钥绝不入库、不在界面回显、不进日志与任何导出包；示例与测试一律使用占位假值。
  - 绝不将真实 `.env*`、密钥文件、本地测试素材与运行现场（`asset/`）或本机私有路径提交到 Git（仓库已配 `.gitignore` 与 `pre-commit` 的 `detect-secrets` 钩子）。
- **分层、契约与类型安全**：
  - 后端遵循 `backend/pyproject.toml` `[tool.importlinter]` 定义的单向分层（`cli > api > runs > eval > labeling > strategies > export > workdir > llm > prompts/skills/sessions/tasks`），保持 `pyright` strict 与 `ruff` 零警告；Core 业务逻辑留在核心库，`cli` 与 `api` 只做入口翻译，保持双入口能力对等。
  - 修改后端 HTTP 路由或模型后，必须重新导出 `backend/openapi.json` 并同步生成 `frontend/src/api-types.gen.ts`（`npm run gen:api`）。
  - 前端遵循 `frontend/.dependency-cruiser.cjs` 与 `frontend/biome.json` 的分层约定（下层禁引 `pages/`、`api/` 禁引 UI 层、页面之间互不引用、禁止循环依赖），保持 `tsc --noEmit` 与 `biome check` 零错误。
  - 界面视觉令牌统一修改 `frontend/tokens.json` 后运行 `npm run tokens:build` 生成 `tokens.css`，不手改生成物。
- **测试隔离与门禁**：
  - 后端测试与 E2E 必须使用隔离的临时 `DATASET_FACTORY_HOME` 与独立随机/分配端口，严禁触碰开发机真实 `~/.dataset_factory/` 数据。
  - 提交前跑本地门禁确认全绿（`.\scripts\verify.ps1` 或 `./scripts/verify.sh`；涉及全链路/界面或收尾时加 `-All` / `--all` 连跑 Playwright E2E）。

## 常用命令

- **后端校验**：`cd backend; uv run ruff check .; uv run ruff format --check .; uv run pyright; uv run lint-imports; uv run pytest --cov=dataset_factory -n auto`
- **前端校验**：`cd frontend; npm run gen:api; npm run tokens:validate; npm run tokens:check; npm run lint; npm run typecheck; npm run depcruise; npm run test; npm run build`
- **一键本地门禁**：`.\scripts\verify.ps1`（Windows）或 `./scripts/verify.sh`（Linux / Git Bash）；全量含 E2E 加 `-All` / `--all`
- **契约与令牌更新**：`cd backend && uv run python scripts/export_openapi.py`；`cd frontend && npm run gen:api` / `npm run tokens:build`
- **本地 Hook 启用**：新克隆仓库执行一次 `git config --local core.hooksPath .githooks`（已兼容 `pre-commit` 与本机 `.git/hooks/pre-push`）

## 协作流程

- 开始工作前先读 `task.md` 并核对 `git status`；优先简单、清晰、聚焦范围的实现，避免堆叠过度设计。
- 涉及架构大改、删除现有机制、未确认的新方向或推送远端 `main` 前，先与用户确认；发现需求不清或有更优方案时直接与用户讨论清楚再动手。
- 本地验证通过后及时按 Conventional Commits 格式提交，不用 `--no-verify` 跳过检查。
