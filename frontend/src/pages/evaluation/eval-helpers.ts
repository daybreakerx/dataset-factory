/**
 * 评测工作台纯函数工具：URL 构造、指标格式化、配置摘要、脏态/校验与领先候选判定。
 */

import type {
  api,
  CandidateSummaryView,
  EvalConfigPayload,
  EvalDimensionPayload,
  EvalItemSummaryView,
  EvalRunStatusView,
  EvalSummaryView,
} from "../../api";

export type WorkdirEntry = Awaited<ReturnType<typeof api.listWorkdirs>>[number];
export type BatchSummary = Awaited<ReturnType<typeof api.listBatches>>[number];
export type StrategySummary = Awaited<ReturnType<typeof api.listStrategies>>[number];

export type EvalView = "overview" | "inspect";
export type ClearSource = "ai" | "human" | "all";
export type EvalMediaKind = "image" | "video";

export const RESERVED_DIMENSION_NAME = "理由";

export const DIMENSION_PRESETS: readonly EvalDimensionPayload[] = [
  { name: "描述准确", kind: "score5" },
  { name: "细节完整", kind: "score5" },
  { name: "无幻觉", kind: "binary" },
];

export const MODE_LABEL: Record<EvalConfigPayload["mode"], string> = {
  dimension: "维度打分",
  pairwise: "两两对比",
  both: "维度+对比",
};

export const RUN_STATUS_LABEL: Record<EvalRunStatusView["status"], string> = {
  idle: "未运行",
  running: "运行中",
  completed: "已完成",
  interrupted: "已中断",
  failed: "运行失败",
};

export function assetUrl(wid: string, item: string): string {
  return `/api/workdirs/${encodeURIComponent(wid)}/items/${encodeURIComponent(item)}/asset`;
}

export function normalizeMediaKind(media: string): EvalMediaKind {
  return media === "video" ? "video" : "image";
}

export function formatScore(value: number | null | undefined): string {
  return value == null ? "—" : value.toFixed(2);
}

export function formatRate(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

export function isItemHumanReviewed(item: EvalItemSummaryView): boolean {
  return (
    Object.keys(item.human_dimensions).length > 0 || item.human_pairwise.length > 0
  );
}

export function hasAnyAiResults(
  summary: EvalSummaryView | null,
  run: EvalRunStatusView,
): boolean {
  if (run.done > 0) return true;
  if (!summary) return false;
  return summary.candidate_summaries.some(
    (c) => c.ai_scored_items > 0 || c.ai_wins + c.ai_losses + c.ai_ties > 0,
  );
}

/** 计算单条素材在某候选批次下的 score5 维度均分（无 score5 分值返回 null）。 */
export function computeItemBatchAvg(
  scoreMap: Record<string, boolean | number> | undefined,
  dimensions: readonly EvalDimensionPayload[],
): number | null {
  if (!scoreMap) return null;
  let sum = 0;
  let count = 0;
  for (const dim of dimensions) {
    if (dim.kind !== "score5") continue;
    const val = scoreMap[dim.name];
    if (typeof val === "number") {
      sum += val;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/** 计算单条素材跨所有候选批次的 AI 或人工均分（用于左侧列表简明状态副标）。 */
export function computeItemOverallAvg(
  item: EvalItemSummaryView,
  candidates: readonly number[],
  dimensions: readonly EvalDimensionPayload[],
  source: "ai" | "human",
): number | null {
  const dict = source === "ai" ? item.ai_dimensions : item.human_dimensions;
  let sum = 0;
  let count = 0;
  for (const seq of candidates) {
    const avg = computeItemBatchAvg(dict[String(seq)]?.scores, dimensions);
    if (avg !== null) {
      sum += avg;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/**
 * 判定综合领先候选集合：
 * - 优先对比 `score5` 综合均分（若存在人工均分以人工均分为主，否则以 AI 均分为主）；
 * - 若综合均分全为空（例如纯 pairwise 或全 binary），回退对比胜率（人工优先于 AI）；
 * - 至少有 1 项有效分值才返回领先者（全为空返回空集）。
 */
export function getLeadingCandidateSeqs(
  candidates: readonly CandidateSummaryView[],
): ReadonlySet<number> {
  if (candidates.length === 0) return new Set();

  const pickLeaders = (
    extractor: (row: CandidateSummaryView) => number | null | undefined,
  ): Set<number> | null => {
    let best = Number.NEGATIVE_INFINITY;
    const leaders: number[] = [];
    for (const row of candidates) {
      const val = extractor(row);
      if (val == null) continue;
      if (val > best + 1e-9) {
        best = val;
        leaders.length = 0;
        leaders.push(row.batch_seq);
      } else if (Math.abs(val - best) <= 1e-9) {
        leaders.push(row.batch_seq);
      }
    }
    return leaders.length > 0 ? new Set(leaders) : null;
  };

  return (
    pickLeaders((r) => r.human_overall_avg) ??
    pickLeaders((r) => r.ai_overall_avg) ??
    pickLeaders((r) => r.human_win_rate) ??
    pickLeaders((r) => r.ai_win_rate) ??
    new Set()
  );
}

/** 生成所有两两对比批次对（按升序 lo < hi）。 */
export function generateCandidatePairs(
  candidates: readonly number[],
): Array<[number, number]> {
  const sorted = [...candidates].sort((a, b) => a - b);
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i];
      const b = sorted[j];
      if (a !== undefined && b !== undefined) {
        pairs.push([a, b]);
      }
    }
  }
  return pairs;
}

/** 构造顶栏左侧的精简配置摘要胶囊文本。 */
export function buildConfigSummary(
  config: EvalConfigPayload,
  strategies: readonly StrategySummary[],
): string | null {
  const count = config.candidates.length;
  if (count === 0) return null;
  const parts = [`${count} 个候选批次`, MODE_LABEL[config.mode]];
  if (config.judge_strategy_id) {
    const st = strategies.find((s) => s.id === config.judge_strategy_id);
    parts.push(`裁判：${st?.name ?? config.judge_strategy_id}`);
  } else {
    parts.push("仅人工质检");
  }
  return parts.join(" · ");
}

/** 归一化配置用于脏态对比（候选升序、维度名 trim、空裁判转 null）。 */
export function normalizeEvalConfig(config: EvalConfigPayload): EvalConfigPayload {
  return {
    candidates: [...new Set(config.candidates)].sort((a, b) => a - b),
    judge_strategy_id: config.judge_strategy_id?.trim()
      ? config.judge_strategy_id.trim()
      : null,
    mode: config.mode,
    dimensions: config.dimensions.map((d) => ({
      name: d.name.trim(),
      kind: d.kind,
    })),
    low_score_threshold: config.low_score_threshold ?? 3.5,
  };
}

export function isEvalConfigEqual(a: EvalConfigPayload, b: EvalConfigPayload): boolean {
  return (
    JSON.stringify(normalizeEvalConfig(a)) === JSON.stringify(normalizeEvalConfig(b))
  );
}

/** 校验配置表单（与后端 `eval/config.py` 保持一致）。 */
export function validateEvalConfig(config: EvalConfigPayload): string | null {
  const normalized = normalizeEvalConfig(config);
  if (
    (normalized.mode === "pairwise" || normalized.mode === "both") &&
    normalized.candidates.length < 2
  ) {
    return "包含两两对比模式时至少需要选择 2 个候选批次";
  }
  if (
    (normalized.mode === "dimension" || normalized.mode === "both") &&
    normalized.dimensions.length === 0
  ) {
    return "包含维度打分模式时至少需要 1 个评测维度";
  }
  const seen = new Set<string>();
  for (const dim of normalized.dimensions) {
    if (!dim.name) {
      return "评测维度名称不能为空";
    }
    if (dim.name === RESERVED_DIMENSION_NAME) {
      return `评测维度名称不可使用保留字「${RESERVED_DIMENSION_NAME}」`;
    }
    if (seen.has(dim.name)) {
      return `评测维度「${dim.name}」重复`;
    }
    seen.add(dim.name);
  }
  return null;
}

/** 启动 AI 评测的前置禁用原因（返回 null 表示可启动）。 */
export function getStartAiRunDisabledReason(config: EvalConfigPayload): string | null {
  if (config.candidates.length === 0) {
    return "请先在评测配置中选择候选批次";
  }
  const formErr = validateEvalConfig(config);
  if (formErr) return formErr;
  if (!config.judge_strategy_id) {
    return "请先在评测配置中指定 AI 裁判策略";
  }
  return null;
}
