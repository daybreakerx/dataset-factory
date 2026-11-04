/**
 * 评测活动模型的纯逻辑：四活动（judge 维度／judge 对比／人工维度／人工对比）的
 * 总量推导、进度计算与页面级状态判定。与渲染分离，规则在这里单测。
 *
 * 口径来源：12 页「骨架（评分中 · 人工进行中）」规格板——四页签恒在、随评测
 * 模式显隐读数；对数与题数的计法＝PRD（判定按「对」计、题＝一条素材）。
 */

import type { EvalSamplesView } from "../../../api/eval";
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

/** 每素材对数上限＝C(pool, 2)（实际对数按各条目有产物的池成员数计）。 */
export function pairsPerItem(config: EvalConfig): number {
  const pool = poolSize(config);
  return (pool * (pool - 1)) / 2;
}

/**
 * 池成员（一个被测或基准批次）的产物素材集——总量推导的原子输入。与 runner
 * 的参评规则对齐：产物按「素材×批次」逐对存在（status=done＝该批次有 caption），
 * 没有产物的候选不产生判定量，也不进人工题单。
 */
export interface PoolMember {
  /** 批次序号（sN 的 N）。 */
  seq: number;
  /** 是被测批次（true）还是基准批次（false）。 */
  isCandidate: boolean;
  /** 该批次有产物的素材主干集合。 */
  done: ReadonlySet<string>;
}

/** 参评条目全集（任一池成员有产物的素材主干并集）。 */
export function participatingStemsOf(members: readonly PoolMember[]): Set<string> {
  const all = new Set<string>();
  for (const member of members) {
    for (const stem of member.done) all.add(stem);
  }
  return all;
}

/**
 * judge 维度总量＝Σ 各被测批次产物数 × 裁判（与 runner 按产物逐对计数一致，
 * 不是条目数×候选数——候选没跑完打标时后者会虚高）。
 */
export function judgeDimensionTotal(
  members: readonly PoolMember[],
  config: EvalConfig,
): number {
  if (!config.dimension_scoring) return 0;
  let done = 0;
  for (const member of members) {
    if (member.isCandidate) done += member.done.size;
  }
  return done * config.judges.length;
}

/** judge 对比总量＝Σ 每条目 C(k, 2)（k＝该条目有产物的池成员数，含基准）× 裁判；
 * 子采样上限（对数）时收口；双序不加倍（按对计）。 */
export function judgePairTotal(
  members: readonly PoolMember[],
  config: EvalConfig,
): number {
  if (!config.pairwise) return 0;
  let pairs = 0;
  for (const stem of participatingStemsOf(members)) {
    let k = 0;
    for (const member of members) {
      if (member.done.has(stem)) k += 1;
    }
    pairs += (k * (k - 1)) / 2;
  }
  const limit = config.pairwise_settings?.limit ?? null;
  if (limit !== null) pairs = Math.min(pairs, limit);
  return pairs * config.judges.length;
}

/** 人工题单条目：一个素材 × 该素材**有产物**的被测候选（盲化与提交按对进行）。 */
export interface HumanQueueItem {
  item: string;
  /** 该素材有产物的被测批次序号（界面盲化，提交时用真身）。 */
  candidates: number[];
}

/**
 * 人工题单：全量＝参评全集逐素材带其有产物候选（全量通道不落名单——暂存设计
 * 口径，在此推导）；否则随机∪定向并集（GET samples 的 random）过滤出有产物
 * 候选。samples 为 null（没跑过）＝null；pool 未知＝null。
 */
export function humanQueueOf(
  members: readonly PoolMember[] | null,
  samples: EvalSamplesView | null,
  config: EvalConfig,
): HumanQueueItem[] | null {
  if (members === null) return null;
  const candidatesOf = (stem: string): number[] => {
    const list: number[] = [];
    for (const member of members) {
      if (member.isCandidate && member.done.has(stem)) list.push(member.seq);
    }
    return list;
  };
  if (config.human.full) {
    const queue: HumanQueueItem[] = [];
    for (const stem of [...participatingStemsOf(members)].sort()) {
      const candidates = candidatesOf(stem);
      if (candidates.length > 0) queue.push({ item: stem, candidates });
    }
    return queue;
  }
  if (samples === null || samples.run_id === null) return null;
  const queue: HumanQueueItem[] = [];
  for (const stem of samples.random) {
    const candidates = candidatesOf(stem);
    if (candidates.length > 0) queue.push({ item: stem, candidates });
  }
  return queue;
}

/** 人工两路总量：题单 Σ 每题有产物候选数（维度）／Σ 每题 C(k,2)（对比，k＝
 * 该题有产物的池成员数含基准）。题单由 humanQueueOf 推导（全量＝参评全集）。 */
export function humanTotals(
  queue: readonly HumanQueueItem[],
  members: readonly PoolMember[] | null,
  config: EvalConfig,
): { dimension: number; pair: number } {
  if (members === null) return { dimension: 0, pair: 0 };
  const poolCountOf = (stem: string): number => {
    let k = 0;
    for (const member of members) {
      if (member.done.has(stem)) k += 1;
    }
    return k;
  };
  let dimension = 0;
  let pair = 0;
  for (const entry of queue) {
    if (config.human.dimension_manual) dimension += entry.candidates.length;
    if (config.human.pairwise_manual) {
      const k = poolCountOf(entry.item);
      pair += (k * (k - 1)) / 2;
    }
  }
  return { dimension, pair };
}

/**
 * 活动读数汇总：judge 两路吃 SSE 逐事件计数（phase 分流），人工两路吃
 * manual-scores 记录数（GET 回「每键最近一条」，计数即完成数）。没开的活动
 * 读数归零——滑块页签随评测模式与人工设置显隐，不在本函数判定。
 */
export function activityProgress(input: {
  config: EvalConfig;
  /** 池成员产物集（null＝未知，总量按 0 呈现）。 */
  pool: PoolMember[] | null;
  /** 人工题单（humanQueueOf 的产物；null＝没跑过或未知）。 */
  humanQueue: HumanQueueItem[] | null;
  /** 人工打分记录（已按 kind 分好组）。 */
  manualDimension: number;
  manualPair: number;
  /** SSE 累计：judge 维度成功数。 */
  judgeDimensionDone: number;
  /** SSE 累计：judge 对比成功数。 */
  judgePairDone: number;
}): Record<ActivityKey, ActivityProgress> {
  const members = input.pool ?? [];
  const human = humanTotals(input.humanQueue ?? [], input.pool, input.config);
  return {
    "judge-dim": {
      done: input.judgeDimensionDone,
      total: judgeDimensionTotal(members, input.config),
    },
    "judge-pair": {
      done: input.judgePairDone,
      total: judgePairTotal(members, input.config),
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
