/**
 * 报告呈现的纯逻辑：κ 的 Landis-Koch 参考带落位、读数与区间的格式化、
 * 各层缺省（未运行／无证据）的判定。只做展示层换算，不产生新统计量。
 */

/** κ 值 → 参考分级带（后端常量随报告携带；没有时用同值本地兜底）。 */
export const LANDIS_KOCH_BANDS: readonly {
  label: string;
  low: number;
  high: number;
}[] = [
  { label: "poor", low: -1, high: -0.01 },
  { label: "slight", low: 0, high: 0.2 },
  { label: "fair", low: 0.21, high: 0.4 },
  { label: "moderate", low: 0.41, high: 0.6 },
  { label: "substantial", low: 0.61, high: 0.8 },
  { label: "almost perfect", low: 0.81, high: 1 },
];

/** κ 落在哪条带（带边界相邻端点不重叠——0.41/0.61/0.81 归上一档）。 */
export function kappaBand(
  kappa: number,
  bands: readonly { label: string; low: number; high: number }[] = LANDIS_KOCH_BANDS,
): { label: string; low: number; high: number } | null {
  for (const band of bands) {
    if (kappa >= band.low && kappa <= band.high) return band;
  }
  return null;
}

/** 区间形状（后端 Bootstrap 百分比法：5–95 分位）。 */
export interface Ci {
  low: number;
  high: number;
}

/** 占比读数形状（点估计＋区间＋n/hits）。 */
export interface Readout {
  value: number | null;
  ci: Ci | null;
  n: number;
  hits: number;
}

/** 百分比读数：0.833 → 83%（点估计；有区间时缀 (low–high%)）。 */
export function percentText(value: number | null): string {
  if (value === null) return "—";
  return `${Math.round(value * 100)}%`;
}

export function readoutText(readout: Readout | null): string {
  if (readout === null) return "—";
  const base = percentText(readout.value);
  if (readout.ci === null) return `${base}（n=${readout.n}）`;
  return `${base}（${Math.round(readout.ci.low * 100)}–${Math.round(
    readout.ci.high * 100,
  )}%，n=${readout.n}）`;
}

/** 数值读数：均分两位小数；κ 两位小数。 */
export function numberText(value: number | null, digits = 2): string {
  if (value === null) return "—";
  return value.toFixed(digits);
}

export function ciText(ci: Ci | null, digits = 2): string {
  if (ci === null) return "";
  return `${ci.low.toFixed(digits)}–${ci.high.toFixed(digits)}`;
}

/** 报告五层的形状收口（layers 是 unknown 字典——在这里给每层一个窄视图）。 */
export interface ReportLayers {
  ranking: {
    method: string;
    comparable: boolean;
    ranking: { batch: string; strength: number; rank: number; ci: Ci | null }[];
    vs_benchmark: Record<string, { win_share: number; n: number }> | null;
  } | null;
  dimensions: {
    batches: { batch: string; mean: number | null; ci: Ci | null; n: number }[];
  } | null;
  trust: {
    landis_koch_bands: { label: string; low: number; high: number }[];
    judges?: Record<
      string,
      {
        kappa: { dimension: string; kappa: number | null; ci: Ci | null; n: number }[];
        confusion: {
          dimension: string;
          counts: { tp: number; fn: number; fp: number; tn: number };
          抓中率: Readout | null;
          漏抓率: Readout | null;
          报警查准: Readout | null;
          误报率: Readout | null;
        }[];
      }
    >;
    dual_order_agreement?: Readout | null;
    pairwise_agreement?: Readout | null;
  } | null;
  badcase: {
    judge_hallucination: Record<string, string[]>;
    manual_low_scores: Record<string, string>;
    targeted?: { items: string[]; precision: Readout | null };
  } | null;
  reproducibility: {
    dataset_source: string | null;
    dataset_license: string | null;
    dsf_version: string | null;
    pairs: number;
    dual_pairs: number;
    calls: number | null;
    planned_calls: number | null;
    judges: unknown;
    candidates: unknown;
  } | null;
}

/** 从 unknown layers 里安全取一层（形状不对按缺省渲染，不抛错）。 */
export function layerOf<K extends keyof ReportLayers>(
  layers: Record<string, unknown> | null | undefined,
  key: K,
): ReportLayers[K] | null {
  if (layers === null || layers === undefined) return null;
  const raw = layers[key];
  if (raw === null || raw === undefined) return null;
  return raw as ReportLayers[K];
}
