/**
 * 评测活动模型的纯逻辑：四活动（judge 维度／judge 对比／人工维度／人工对比）的
 * 总量推导、进度计算与页面级状态判定。与渲染分离，规则在这里单测。
 *
 * 口径来源：12 页「骨架（评分中 · 人工进行中）」规格板——四页签恒在、随评测
 * 模式显隐读数；对数与题数的计法＝PRD（判定按「对」计、题＝一条素材）。
 */

import type { components } from "../../../api-types.gen";

export type EvalConfig = components["schemas"]["EvalConfigPayload"];

/** 四活动键（活动滑块的页签序：judge 维度→judge 对比→人工维度→人工对比）。 */
export type ActivityKey = "judge-dim" | "judge-pair" | "human-dim" | "human-pair";

export interface ActivityDef {
  key: ActivityKey;
  label: string;
}

export const ACTIVITIES: readonly ActivityDef[] = [
  { key: "judge-dim", label: "judge 维度" },
  { key: "judge-pair", label: "judge 对比" },
  { key: "human-dim", label: "人工维度" },
  { key: "human-pair", label: "人工对比" },
];

export interface ActivityProgress {
  done: number;
  total: number;
}

/** 对战池＝候选＋（有基准时的）基准。 */
export function poolSize(config: EvalConfig): number {
  return config.candidates.length + (config.benchmark === null ? 0 : 1);
}

/** 每素材对数＝C(pool, 2)。 */
export function pairsPerItem(config: EvalConfig): number {
  const pool = poolSize(config);
  return (pool * (pool - 1)) / 2;
}

/** judge 维度总量＝条目 × 候选 × 裁判（调用量＝判定量）。 */
export function judgeDimensionTotal(itemCount: number, config: EvalConfig): number {
  if (!config.dimension_scoring) return 0;
  return itemCount * config.candidates.length * config.judges.length;
}

/** judge 对比总量＝对数（按对计，双序不加倍）；子采样上限（对数）时收口。 */
export function judgePairTotal(itemCount: number, config: EvalConfig): number {
  if (!config.pairwise) return 0;
  const all = itemCount * pairsPerItem(config);
  const limit = config.pairwise_settings?.limit ?? null;
  const pairs = limit === null ? all : Math.min(all, limit);
  return pairs * config.judges.length;
}

/** 人工两路总量：题单 × 每题候选数 / × 每题对数。题单口径＝全量时参评条目
 * 全集（全量通道不落名单，见暂存设计「人工样本题单随运行留痕」）、否则
 * 随机∪定向并集（GET samples 的 random 字段）——由页面层算好队列再传长度。 */
export function humanTotals(
  queueCount: number,
  config: EvalConfig,
): { dimension: number; pair: number } {
  return {
    dimension: config.human.dimension_manual
      ? queueCount * config.candidates.length
      : 0,
    pair: config.human.pairwise_manual ? queueCount * pairsPerItem(config) : 0,
  };
}

/**
 * 活动读数汇总：judge 两路吃 SSE 逐事件计数（phase 分流），人工两路吃
 * manual-scores 记录数（GET 回「每键最近一条」，计数即完成数）。没开的活动
 * 读数归零——滑块页签随评测模式与人工设置显隐，不在本函数判定。
 */
export function activityProgress(input: {
  itemCount: number;
  config: EvalConfig;
  /** 人工题单长度（全量＝参评条目全集；否则随机∪定向并集；没跑过＝0）。 */
  humanQueueCount: number;
  /** 人工打分记录（已按 kind 分好组）。 */
  manualDimension: number;
  manualPair: number;
  /** SSE 累计：judge 维度成功数。 */
  judgeDimensionDone: number;
  /** SSE 累计：judge 对比成功数。 */
  judgePairDone: number;
}): Record<ActivityKey, ActivityProgress> {
  const human = humanTotals(input.humanQueueCount, input.config);
  return {
    "judge-dim": {
      done: input.judgeDimensionDone,
      total: judgeDimensionTotal(input.itemCount, input.config),
    },
    "judge-pair": {
      done: input.judgePairDone,
      total: judgePairTotal(input.itemCount, input.config),
    },
    "human-dim": { done: input.manualDimension, total: human.dimension },
    "human-pair": { done: input.manualPair, total: human.pair },
  };
}

/** 页面级状态（规格板「页面级状态共 7 个」的机器可判子集＋报告入口条件）。 */
export type EvalPageState = "empty" | "fresh" | "running" | "interrupted" | "completed";

/**
 * 状态判定：无选择＝empty；从没跑过（samples.run_id=null 且无报告）＝fresh；
 * 运行注册表有 running＝running；有报告＝completed；跑过但没报告＝interrupted
 * （失败/中断都可能——重跑或按运行重出报告是两个出口）。
 */
export function pageStateOf(input: {
  selected: boolean;
  running: boolean;
  samplesRunId: string | null;
  reportCount: number;
}): EvalPageState {
  if (!input.selected) return "empty";
  if (input.running) return "running";
  if (input.reportCount > 0) return "completed";
  if (input.samplesRunId !== null) return "interrupted";
  return "fresh";
}

/** 状态 chip 文案与态色（i-circle-play 灰＝未开始等，详见规格板 Copy 段）。 */
export const STATE_BADGE: Record<EvalPageState, { text: string; tone: string }> = {
  empty: { text: "", tone: "" },
  fresh: { text: "尚未开始", tone: "text-n-400" },
  running: { text: "评分中", tone: "text-info-ink" },
  interrupted: { text: "已中断", tone: "text-warn-ink" },
  completed: { text: "已完成", tone: "text-ok-ink" },
};
