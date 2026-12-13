/**
 * Dataset Factory 单仓同步配置（scripts/make-bundle.mjs 与 scripts/sync.mjs 共用）。
 */
export const DISPLAY_NAME = "Dataset Factory";
export const PROJECT_SLUG = "dataset-factory";
export const BRIDGE_DIR_NAME = "dataset-factory-sync-bridge";
export const DEFAULT_BRANCH = "main";
export const NEXT_STEPS = [
  "快速门禁   .\\scripts\\verify.ps1",
  "全量E2E    .\\scripts\\verify.ps1 -All",
  "启动服务   .\\start.bat",
];

// 本地 → 云端分卷阈值与单卷大小（避开 Gemini 从 Google Drive 下载 10 MB 上限）
export const CLOUD_SPLIT_THRESHOLD_BYTES = 9 * 1024 * 1024;
export const CLOUD_PART_BYTES = 8 * 1024 * 1024;
