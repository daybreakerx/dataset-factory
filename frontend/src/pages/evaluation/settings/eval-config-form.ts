/**
 * 评测设置表单的纯逻辑：表单草稿形状、缺省值、payload 组装、解禁判定与
 * Schema 预览派生。与渲染分离——组装与校验规则在这里单测，组件只管交互。
 *
 * 口径来源：13 页「评测设置」规格板＋契约 EvalConfigPayload。设置页不管
 * 人工介入参数（归主页面人工设置弹窗）——草稿不含 human，保存时从既有
 * 配置原样携带（新建＝不介入缺省）。
 */
import type { components } from "../../../api-types.gen";

export type EvalBatchView = components["schemas"]["EvalBatchView"];
export type EvalConfigPayload = components["schemas"]["EvalConfigPayload"];
export type EvalDimensionPayload = components["schemas"]["EvalDimensionPayload"];
export type EvalHumanPayload = components["schemas"]["EvalHumanPayload"];

/** 评测模式三选（评测模式卡的分段值）：both＝两者都评（默认居首）。 */
export type EvalMode = "both" | "dimension" | "pairwise";

/** 双序策略三档（契约 EvalPairwisePayload.dual_order 的前端别名）。 */
export type DualOrder = "full" | "sampled" | "none";

/** 维度预设（PRD 首批两维度＋幻觉是非判断；「预设」章只盖这三条）。 */
export const PRESET_DIMENSIONS: readonly EvalDimensionPayload[] = [
  { name: "场景描述", kind: "score5" },
  { name: "画面风格", kind: "score5" },
  { name: "无幻觉", kind: "binary" },
];

/** 新建批次的人工介入缺省＝不介入（judge 全自动，日常零人工）。 */
export const NO_INTERVENTION_HUMAN: EvalHumanPayload = {
  dimension_manual: false,
  full: false,
  pairwise_manual: false,
  random_enabled: false,
  targeted_enabled: false,
};

/** 表单草稿：配置的可编辑形状（human 与来源/许可不在设置页编辑，保存时携带）。
 *  数字输入（范围上限／抽验比例）以字符串持有——空串＝未填，解析与校验在
 *  payloadOf／canSave 统一做，输入框不做中间转换。 */
export interface EvalConfigDraft {
  mode: EvalMode;
  /** 基准批次序号（sN 的 N）；null＝无基准（候选互比）。 */
  benchmark: number | null;
  /** 被测批次序号清单。 */
  candidates: number[];
  /** 裁判策略库 ID 清单（多裁判＝多条；""＝该组未选）。 */
  judges: string[];
  /** 维度清单（开了维度评分才非空）。 */
  dimensions: EvalDimensionPayload[];
  /** 对比范围上限（对数）的输入串；空串＝全量。 */
  pairwiseLimit: string;
  dualOrder: DualOrder;
  /** 随机抽验双序比例（1–100）的输入串；仅 dualOrder＝sampled 时有效。 */
  dualOrderRatio: string;
}

/** 配置 → 模式（编辑态带入表单时反解）。 */
export function modeOf(config: EvalConfigPayload): EvalMode {
  if (config.dimension_scoring && config.pairwise) return "both";
  if (config.dimension_scoring) return "dimension";
  return "pairwise";
}

/** 新建缺省草稿：两者都评、无基准、三维度预设、全量双序。 */
export function emptyDraft(): EvalConfigDraft {
  return {
    mode: "both",
    benchmark: null,
    candidates: [],
    judges: [""],
    dimensions: PRESET_DIMENSIONS.map((dimension) => ({ ...dimension })),
    pairwiseLimit: "",
    dualOrder: "full",
    dualOrderRatio: "",
  };
}

/** 既有配置 → 草稿（编辑态带入）。 */
export function draftOf(config: EvalConfigPayload): EvalConfigDraft {
  const settings = config.pairwise_settings ?? null;
  return {
    mode: modeOf(config),
    benchmark: config.benchmark ?? null,
    candidates: [...config.candidates],
    judges: config.judges.length > 0 ? [...config.judges] : [""],
    dimensions: config.dimensions.map((dimension) => ({ ...dimension })),
    pairwiseLimit:
      settings?.limit === null || settings?.limit === undefined
        ? ""
        : String(settings.limit),
    dualOrder: settings?.dual_order ?? "full",
    dualOrderRatio:
      settings?.dual_order_ratio === null || settings?.dual_order_ratio === undefined
        ? ""
        : String(settings.dual_order_ratio),
  };
}

/** 保存时随配置原样携带、设置页不编辑的三件。 */
export interface ConfigCarry {
  human: EvalHumanPayload;
  datasetSource: string | null;
  datasetLicense: string | null;
}

/** 草稿 → 契约 payload（全量替换口径：模式决定 pairwise_settings 与 dimensions 的有无）。 */
export function payloadOf(
  draft: EvalConfigDraft,
  carry: ConfigCarry,
): EvalConfigPayload {
  const pairwiseOn = draft.mode !== "dimension";
  const dimensionOn = draft.mode !== "pairwise";
  const limitText = draft.pairwiseLimit.trim();
  const ratioText = draft.dualOrderRatio.trim();
  return {
    benchmark: draft.benchmark,
    candidates: [...draft.candidates],
    dataset_license: carry.datasetLicense,
    dataset_source: carry.datasetSource,
    dimension_scoring: dimensionOn,
    dimensions: dimensionOn ? draft.dimensions.map((d) => ({ ...d })) : [],
    human: carry.human,
    judges: draft.judges.filter((id) => id !== ""),
    pairwise: pairwiseOn,
    pairwise_settings: pairwiseOn
      ? {
          dual_order: draft.dualOrder,
          dual_order_ratio:
            draft.dualOrder === "sampled" && ratioText !== ""
              ? Number(ratioText)
              : null,
          limit: limitText === "" ? null : Number(limitText),
        }
      : null,
  };
}

/** 解禁判定（规格板「齐备常态」条）：被测 ≥1 ∧ 裁判 ≥1 ∧ 维度模式下维度 ≥1 ∧
 *  范围上限为空或 ≥1 整数 ∧ 抽验双序比例 1–100（选中该档时）。 */
export function canSave(draft: EvalConfigDraft): boolean {
  if (draft.candidates.length < 1) return false;
  if (draft.judges.filter((id) => id !== "").length < 1) return false;
  if (draft.mode !== "pairwise" && draft.dimensions.length < 1) return false;
  if (draft.mode !== "dimension") {
    const limitText = draft.pairwiseLimit.trim();
    if (limitText !== "" && (!/^\d+$/.test(limitText) || Number(limitText) < 1)) {
      return false;
    }
    if (draft.dualOrder === "sampled") {
      const ratioText = draft.dualOrderRatio.trim();
      if (
        ratioText === "" ||
        !/^\d+$/.test(ratioText) ||
        Number(ratioText) < 1 ||
        Number(ratioText) > 100
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Schema 预览（自动派生）：维度清单 → 结构化输出的约束形状（「理由」是固定字段）。 */
export function schemaPreviewOf(dimensions: readonly EvalDimensionPayload[]): string {
  const lines = dimensions.map((dimension) =>
    dimension.kind === "binary"
      ? `  "${dimension.name}": { "type": "string", "enum": ["有", "无"] }`
      : `  "${dimension.name}": { "type": "integer", "enum": [1, 2, 3, 4, 5] }`,
  );
  lines.push(`  "理由": { "type": "string" }`);
  return `{\n${lines.join(",\n")}\n}`;
}

/** 新批次的缺省名：j<N>（N＝既有打分批次最大序号＋1，与设计样张 j1／j2 同源）。 */
export function nextEvalBatchName(existing: readonly EvalBatchView[]): string {
  const maxSeq = existing.reduce((acc, entry) => Math.max(acc, entry.seq), 0);
  return `j${maxSeq + 1}`;
}

/** 批次行显示名：sN · 策略名（下拉与列表同口径）。 */
export function batchLine(batch: components["schemas"]["BatchView"]): string {
  return `${batch.id} · ${batch.name}`;
}
