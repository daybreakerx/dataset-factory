/**
 * 评测配置表单纯逻辑测试：模式反解、payload 组装（模式联动与携带件）、
 * 解禁判定边界、Schema 预览派生与缺省名。
 */
import { describe, expect, it } from "vitest";
import type { components } from "../../../api-types.gen";
import {
  canSave,
  draftOf,
  emptyDraft,
  modeOf,
  NO_INTERVENTION_HUMAN,
  nextEvalBatchName,
  payloadOf,
  schemaPreviewOf,
} from "./eval-config-form";

type EvalConfigPayload = components["schemas"]["EvalConfigPayload"];

const fullCarry = {
  human: NO_INTERVENTION_HUMAN,
  datasetSource: "DOCCI",
  datasetLicense: "CC",
};

describe("modeOf", () => {
  it("两布尔反解三档模式", () => {
    expect(
      modeOf({ dimension_scoring: true, pairwise: true } as EvalConfigPayload),
    ).toBe("both");
    expect(
      modeOf({ dimension_scoring: true, pairwise: false } as EvalConfigPayload),
    ).toBe("dimension");
    expect(
      modeOf({ dimension_scoring: false, pairwise: true } as EvalConfigPayload),
    ).toBe("pairwise");
  });
});

describe("payloadOf", () => {
  it("两者都评：两层都开、pairwise_settings 全量双序", () => {
    const draft = { ...emptyDraft(), candidates: [2, 3], judges: ["st-1"] };
    const payload = payloadOf(draft, fullCarry);
    expect(payload.dimension_scoring).toBe(true);
    expect(payload.pairwise).toBe(true);
    expect(payload.pairwise_settings?.dual_order).toBe("full");
    expect(payload.dimensions).toHaveLength(3);
    expect(payload.human).toEqual(NO_INTERVENTION_HUMAN);
    expect(payload.dataset_source).toBe("DOCCI");
  });

  it("只对比排名：维度清空、pairwise_settings 保留；范围与抽验比例从输入串解析", () => {
    const draft = {
      ...emptyDraft(),
      mode: "pairwise" as const,
      candidates: [2],
      judges: ["st-1"],
      dimensions: [],
      pairwiseLimit: "500",
      dualOrder: "sampled" as const,
      dualOrderRatio: "30",
    };
    const payload = payloadOf(draft, fullCarry);
    expect(payload.dimension_scoring).toBe(false);
    expect(payload.dimensions).toEqual([]);
    expect(payload.pairwise_settings).toEqual({
      dual_order: "sampled",
      dual_order_ratio: 30,
      limit: 500,
    });
  });

  it("只维度评分：pairwise_settings 置空", () => {
    const draft = {
      ...emptyDraft(),
      mode: "dimension" as const,
      candidates: [2],
      judges: ["st-1"],
    };
    const payload = payloadOf(draft, fullCarry);
    expect(payload.pairwise).toBe(false);
    expect(payload.pairwise_settings).toBeNull();
  });

  it("未选完的裁判组不进 judges", () => {
    const draft = { ...emptyDraft(), candidates: [2], judges: ["st-1", ""] };
    expect(payloadOf(draft, fullCarry).judges).toEqual(["st-1"]);
  });
});

describe("canSave", () => {
  it("缺被测／缺裁判／维度模式缺维度都不解禁", () => {
    const base = emptyDraft();
    expect(canSave(base)).toBe(false); // 无被测、无裁判
    expect(canSave({ ...base, candidates: [2] })).toBe(false); // 无裁判
    expect(
      canSave({ ...base, candidates: [2], judges: ["st-1"], dimensions: [] }),
    ).toBe(false); // 维度模式（both 含维度评分）无维度
    expect(canSave({ ...base, candidates: [2], judges: ["st-1"] })).toBe(true);
  });

  it("对比排名模式不要求维度；抽验双序比例必须 1–100", () => {
    const pairwiseBase = {
      ...emptyDraft(),
      mode: "pairwise" as const,
      candidates: [2],
      judges: ["st-1"],
      dimensions: [],
    };
    expect(canSave(pairwiseBase)).toBe(true);
    expect(
      canSave({ ...pairwiseBase, dualOrder: "sampled" as const, dualOrderRatio: "" }),
    ).toBe(false);
    expect(
      canSave({ ...pairwiseBase, dualOrder: "sampled" as const, dualOrderRatio: "0" }),
    ).toBe(false);
    expect(
      canSave({
        ...pairwiseBase,
        dualOrder: "sampled" as const,
        dualOrderRatio: "101",
      }),
    ).toBe(false);
    expect(
      canSave({
        ...pairwiseBase,
        dualOrder: "sampled" as const,
        dualOrderRatio: "100",
      }),
    ).toBe(true);
  });

  it("范围上限为空＝全量合法；非正整数不解禁", () => {
    const base = { ...emptyDraft(), candidates: [2], judges: ["st-1"] };
    expect(canSave({ ...base, pairwiseLimit: "" })).toBe(true);
    expect(canSave({ ...base, pairwiseLimit: "0" })).toBe(false);
    expect(canSave({ ...base, pairwiseLimit: "3000" })).toBe(true);
  });
});

describe("draftOf", () => {
  it("既有配置往返不丢字段；空裁判清单回退一组未选", () => {
    const config: EvalConfigPayload = {
      benchmark: 1,
      candidates: [2, 3],
      dataset_license: "CC",
      dataset_source: "DOCCI",
      dimension_scoring: true,
      dimensions: [{ name: "场景描述", kind: "score5" }],
      human: NO_INTERVENTION_HUMAN,
      judges: ["st-1"],
      pairwise: true,
      pairwise_settings: { dual_order: "sampled", dual_order_ratio: 30, limit: 500 },
    };
    const draft = draftOf(config);
    expect(draft.benchmark).toBe(1);
    expect(draft.pairwiseLimit).toBe("500");
    expect(draft.dualOrder).toBe("sampled");
    expect(draft.dualOrderRatio).toBe("30");
    expect(payloadOf(draft, fullCarry)).toEqual(config);
    expect(draftOf({ ...config, judges: [] }).judges).toEqual([""]);
  });
});

describe("schemaPreviewOf 与缺省名", () => {
  it("五档维度出整数枚举、是非维度出有/无、理由固定字段殿后", () => {
    const preview = schemaPreviewOf([
      { name: "场景描述", kind: "score5" },
      { name: "无幻觉", kind: "binary" },
    ]);
    expect(preview).toContain(
      '"场景描述": { "type": "integer", "enum": [1, 2, 3, 4, 5] }',
    );
    expect(preview).toContain('"无幻觉": { "type": "string", "enum": ["有", "无"] }');
    expect(preview.endsWith('  "理由": { "type": "string" }\n}')).toBe(true);
  });

  it("新批次缺省名＝既有最大序号＋1", () => {
    expect(nextEvalBatchName([])).toBe("j1");
    expect(
      nextEvalBatchName([
        { seq: 1 },
        { seq: 3 },
      ] as components["schemas"]["EvalBatchView"][]),
    ).toBe("j4");
  });
});
