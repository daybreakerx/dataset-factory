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
- **本地 Hook 启用**：新克隆仓库执行一次 `git config --local core.hooksPath .githooks`（已兼容 `pre-commit`、本机 `.git/hooks/pre-push` 与提交后自动打包同步）

## 协作流程

- 开始工作前先读 `task.md` 并核对 `git status`；优先简单、清晰、聚焦范围的实现，避免堆叠过度设计。
- 涉及架构大改、删除现有机制、未确认的新方向或推送远端 `main` 前，先与用户确认；发现需求不清或有更优方案时直接与用户讨论清楚再动手。
- 本地验证通过后及时按 Conventional Commits 格式提交，不用 `--no-verify` 跳过检查。

## 云端（Gemini 沙盒）协作与同步规范（v2.1）

本项目通过 Google Drive 中的 `dataset-factory-sync-bridge/` 文件夹与本地 Windows 主仓库互传 Git bundle，采用极简单通道协作（`HANDOFF.md` → `dataset-factory-to-local.bundle` + `REPORT.md`）。

### 沙盒环境初始化（无跨对话缓存，新会话首次运行）

云端沙盒为 Debian 12 (x64)，无 `/etc` 常驻写权限且默认非交互式非登录 shell。首次进入先装好 Node 22 + `uv` + Python 3.12（幂等，耗时约 7 秒）：

```bash
set -euo pipefail
mkdir -p "$HOME/.local/bin"

if [ ! -x "$HOME/.local/node-v22/bin/node" ]; then
  NODE_TAR=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk '/linux-x64\.tar\.xz$/ {print $2}')
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$NODE_TAR" -o "/tmp/$NODE_TAR"
  mkdir -p "$HOME/.local/node-v22"
  tar -xJf "/tmp/$NODE_TAR" -C "$HOME/.local/node-v22" --strip-components=1
  rm -f "/tmp/$NODE_TAR"
fi

if [ ! -x "$HOME/.local/bin/uv" ]; then
  curl -fsSL https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-unknown-linux-gnu.tar.gz -o /tmp/uv.tar.gz
  tar -xzf /tmp/uv.tar.gz -C /tmp
  mv /tmp/uv-x86_64-unknown-linux-gnu/uv /tmp/uv-x86_64-unknown-linux-gnu/uvx "$HOME/.local/bin/"
  rm -rf /tmp/uv.tar.gz /tmp/uv-x86_64-unknown-linux-gnu
fi

export PATH="$HOME/.local/node-v22/bin:$HOME/.local/bin:$PATH"
PATH_LINE='export PATH="$HOME/.local/node-v22/bin:$HOME/.local/bin:$PATH"'
for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  grep -qxF "$PATH_LINE" "$rc" 2>/dev/null || echo "$PATH_LINE" >> "$rc"
done

uv python install 3.12
node -v && npm -v && uv --version && uv python find 3.12
```

> **云端防坑提示**：
> - 后续每条用到 `node` / `npm` / `uv` 的命令前，若非交互 shell 未加载 `~/.bashrc`，显式加上 `export PATH="$HOME/.local/node-v22/bin:$HOME/.local/bin:$PATH"`。
> - `/tmp` 所在根分区通常较小且可能被清理，仓库克隆与缓存请放在 `$HOME` 下（如 `$HOME/work`）。

### 开工步骤

1. **定位中转目录并读取交接方案**：
   - 在 Google Drive 搜索文件夹 `dataset-factory-sync-bridge` 拿到父文件夹 ID，列出目录内文件；
   - 检查是否已有未消费的 `dataset-factory-to-local.bundle`（或 `.part*`）——若有，说明上一轮本地尚未合并，先提醒用户运行 `sync.cmd`；
   - 若目录内存在 `HANDOFF.md`，下载并精读全部目标、约束、接口契约、定稿文案与自检要求。
2. **下载基线包并完整克隆**（**严禁 `--depth` 浅克隆**；克隆到 `$HOME/work`）：
   - 下载 `dataset-factory-to-cloud.bundle`；若已超 9 MiB 自动分卷为 `.part000`、`.part001`…，下载全部分卷后先执行 `cat dataset-factory-to-cloud.bundle.part* > dataset-factory-to-cloud.bundle` 合并。

```bash
git bundle list-heads dataset-factory-to-cloud.bundle
git clone -b main dataset-factory-to-cloud.bundle "$HOME/work"
cd "$HOME/work"
git config user.name "Gemini Cloud"
git config user.email "cloud-agent@local"
git log --oneline -n 5
```

3. **安装依赖与验证边界**：
   - **安装依赖**：
     - 后端：`cd backend && uv sync --frozen`
     - 前端：`cd frontend && npm ci`
     - E2E（如需跑浏览器测试）：`cd e2e && npm ci`
   - **契约与令牌生成物**：若修改了后端 HTTP 路由/模型，必须重新导出 `backend/openapi.json` 并运行 `npm run gen:api`；若修改了 `frontend/tokens.json`，必须运行 `npm run tokens:build`。
   - **云端可跑检查**（云端为 Linux 且无 `pwsh`，统一使用 `bash scripts/verify.sh` 而非 `verify.ps1`）：
     - **常规门禁（fast 档）**：`bash scripts/verify.sh`（覆盖后端 `ruff` / `pyright` / `import-linter` / `pytest` + 覆盖率门槛 / `OpenAPI` 漂移 / `pre-commit`，以及前端 `gen:api` / `tokens` / `Biome` / `tsc` / `depcruise` / `Vitest` / `Vite build`；若 `pre-commit` 因网络无法拉取 hook 仓库，可逐项跑其余步骤）。
     - **全量 E2E（slow 档）**：沙盒已预装 `/usr/bin/chromium`（及共享库），无需下载 Playwright 浏览器，可直接运行：
       `PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/chromium bash scripts/verify.sh --all`
   - **留待本地验证**：
     - L3 真端点测试（`pytest -m live`，依赖真实模型端点与密钥）。
     - Windows 启动脚本（`start.bat` / `stop.bat` / `verify.ps1`）、全局 `dsf` 工具安装、本机 `~/.dataset_factory/` 与 `asset/` 大素材实测。
   - **大素材 / 截图通道**：如需传递脱敏测试素材或问题截图，统一放 `dataset-factory-sync-bridge/media/`，禁止提交进 Git。

### 执行与熔断纪律（执行 `HANDOFF.md` 时必守）

1. **严守方案边界与定稿文案**：不顺手改无关模块或升级无关依赖；`HANDOFF.md` 中给出的面向用户文案原样写入。
2. **按 Step 推进并逐阶 Commit**：每步自检通过后再 `git commit`。
3. **3 次报错自动熔断**：同一报错连续修复 **3 次** 仍未通过时，严禁通过降级断言、跳过检查或临时绕过蒙混过关——立即停手、回退未通过脏改动，将已完成且通过的 Commit 打包回传（若 0 新提交则无需打空 bundle），在 `REPORT.md` 标记 `PARTIAL` 或 `BLOCKED` 并附完整报错。
4. **收工自审 diff**：打包前对 `git diff origin/main..HEAD` 做一轮完整自审，确认无契约遗漏、无无关改动与调试残留后再提交打包。

### 收工回传（必做）

1. 上传前确认 Drive 的 `dataset-factory-sync-bridge/` 目录内**没有**未消费的 `dataset-factory-to-local.bundle`（或 `.part*`）及旧 `REPORT.md`。
2. **增量打包与校验**（若 `BLOCKED` 且 0 新提交则跳过打包，仅上传 `REPORT.md`；单次 Drive 上传建议 ≤ 5 MB，实测 13 MB 会触发 HTTP 413）：

```bash
git status
git add -A
git commit -m "feat: 用中文简述本轮改动"   # 若最后一步已提交则跳过
git bundle create ../dataset-factory-to-local.bundle HEAD main ^origin/main
git bundle verify ../dataset-factory-to-local.bundle
```

3. 校验通过且确认包含 `refs/heads/main` 后：
   - 若 `≤ 5 MB`：直接上传 `dataset-factory-to-local.bundle` 与 `REPORT.md`。
   - 若需全量回传（`git bundle create ../dataset-factory-to-local.bundle HEAD --branches --tags`）或单包超过 `5 MB`：先执行 `split -b 4M -d -a 3 ../dataset-factory-to-local.bundle ../dataset-factory-to-local.bundle.part` 切片并上传全部 `.part*` 与 `REPORT.md`。
4. 上传完成后提醒用户在本地双击 `sync.cmd` 合并（同步脚本已彻底取消自动 push，合并后由本地主模型验收收口再手动推送）。

### Git 与同步红线

1. 严禁浅克隆（`--depth`）或改写已回传的提交历史（`reset --hard` / `rebase` / `--amend`）。
2. 严禁把 `dataset-factory-sync-bridge/`、`node_modules/`、`.venv/`、`dist/`、`asset/`、密钥或测试临时产物强行提交入库。
