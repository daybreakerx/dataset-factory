# 任务进度与状态快照

> 开始工作前先读本文件与 `AGENTS.md`，并核对 `git status`。

## 1. 当前状态快照

- **仓库结构**：单仓库扁平结构，主分支 `main`，远端 `origin`（`https://github.com/daybreakerx/dataset-factory.git`）。
- **CI 与本地门禁**：`.github/workflows/ci.yml` 包含 `test`（Ubuntu + Windows）、`frontend`、`e2e` 三个任务；本地通过 `scripts/verify.ps1` / `scripts/verify.sh` 与 CI 保持一致。
- **当前基线**：
  - Round 1：已完成深墨黑极简工作室视觉体系与主壳层优化。
  - Round 2：已完成评测子系统极简化重构（工作目录直挂 `.dsf/eval/`、8 个 HTTP 端点、零快照实时汇总）。
  - Round 3：已彻底重做「质检与评测」工作台 UI（统一紧凑顶栏、配置弹窗、汇总概览 KPI/排行/维度横向对比条/可跳转素材明细、沉浸式逐条质检工作台与高清媒体预览、二次确认清空弹窗），并补齐 Vitest 单测与 Playwright E2E 回归覆盖。

## 2. 待办事项

- [x] 轻量化彻底改造：梳理并砍掉过度设计（含评估批次快照等复杂机制），进行极简化改造与界面视觉优化。
- [ ] 本地主仓库实测验证：结合真实模型端点与大素材工作目录体验质检与评测全链路，确认无误后推送远端 `main`。
