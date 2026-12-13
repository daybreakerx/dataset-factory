# 任务进度与状态快照

> 开始工作前先读本文件与 `AGENTS.md`，并核对 `git status`。

## 1. 当前状态快照

- **仓库结构**：单仓库扁平结构，主分支 `main`，远端 `origin`（`https://github.com/daybreakerx/dataset-factory.git`）。
- **CI 与本地门禁**：`.github/workflows/ci.yml` 包含 `test`（Ubuntu + Windows）、`frontend`、`e2e` 三个任务；本地通过 `scripts/verify.ps1` / `scripts/verify.sh` 与 CI 保持一致。
- **当前基线**：已完成内外双仓合并扁平化，移除 Pixso 设计稿管理及冗余开发/度量/文档生成机制，重写精简版 `AGENTS.md` 与本文件。

## 2. 待办事项

- [ ] 轻量化彻底改造：梳理并砍掉过度设计（含评估批次快照等复杂机制），进行极简化改造与界面视觉优化。
