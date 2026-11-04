/**
 * 活动模型纯逻辑测试：总量推导（池成员产物集／子采样收口／裁判倍数）、
 * 人工题单推导、进度汇总、页面级状态判定。
 */
import { describe, expect, it } from "vitest";
import type { components } from "../../../api-types.gen";
import {
  activityProgress,
  humanQueueOf,
  humanTotals,
  judgeDimensionTotal,
  judgePairTotal,
  type PoolMember,
  pageStateOf,
  pairsPerItem,
  poolSize,
} from "./activity-model";

type EvalConfig = components["schemas"]["EvalConfigPayload"];

function config(partial: Partial<EvalConfig>): EvalConfig {
  return {
    benchmark: null,
    candidates: [2, 3, 4],
    dimension_scoring: true,
    dimensions: [{ name: "场景描述", kind: "score5" }],
    human: {
      dimension_manual: true,
      full: false,
      pairwise_manual: true,
      random_enabled: true,
      targeted_enabled: false,
    },
    judges: ["st-1"],
    pairwise: true,
    ...partial,
  };
}

function member(seq: number, stems: string[], isCandidate = true): PoolMember {
  return { seq, isCandidate, done: new Set(stems) };
}

/** 常用池：500 条素材、候选 s2/s3/s4 全有产物、基准 s1 全有产物。 */
function fullPool(count: number): PoolMember[] {
  const stems = Array.from({ length: count }, (_, i) => `item-${i}`);
  return [
    member(1, stems, false),
    member(2, stems),
    member(3, stems),
    member(4, stems),
  ];
}

describe("对战池与对数", () => {
  it("无基准＝候选数；有基准＋1；对数上限＝C(pool,2)", () => {
    expect(poolSize(config({}))).toBe(3);
    expect(poolSize(config({ benchmark: 1 }))).toBe(4);
    expect(pairsPerItem(config({}))).toBe(3);
    expect(pairsPerItem(config({ benchmark: 1 }))).toBe(6);
  });
});

describe("judge 总量", () => {
  it("维度＝Σ各被测批次产物数×裁判；对比＝Σ每条目C(k,2)×裁判（k=该条目有产物的池成员数）", () => {
    const base = config({ benchmark: 1 });
    expect(judgeDimensionTotal(fullPool(500), base)).toBe(1500);
    expect(judgePairTotal(fullPool(500), base)).toBe(3000);
    expect(
      judgePairTotal(fullPool(500), config({ benchmark: 1, judges: ["a", "b"] })),
    ).toBe(6000);
  });

  it("候选没跑完打标只按产物计：缺产物的候选不出量、也不出对", () => {
    const pool = [
      member(1, ["a", "b"], false),
      member(2, ["a", "b"]),
      member(3, []),
      member(4, ["a"]),
    ];
    // 维度＝s2(2)+s4(1)=3；对比：a 有 s1/s2/s4 三成员＝C(3,2)=3，b 有两成员＝1，共 4。
    expect(judgeDimensionTotal(pool, config({}))).toBe(3);
    expect(judgePairTotal(pool, config({}))).toBe(4);
  });

  it("子采样上限按对数收口；未开的模式为 0", () => {
    const limited = config({
      benchmark: 1,
      pairwise_settings: { dual_order: "full", dual_order_ratio: null, limit: 100 },
    });
    expect(judgePairTotal(fullPool(500), limited)).toBe(100);
    expect(
      judgeDimensionTotal(fullPool(500), config({ dimension_scoring: false })),
    ).toBe(0);
    expect(judgePairTotal(fullPool(500), config({ pairwise: false }))).toBe(0);
  });
});

describe("人工题单与总量", () => {
  const pool = [
    member(1, ["a", "b", "c"], false),
    member(2, ["a", "b", "c"]),
    member(3, ["a"]),
    member(4, []),
  ];

  it("全量＝参评全集逐素材带其有产物候选；非全量＝随机题单过滤产物候选", () => {
    const fullQueue = humanQueueOf(
      pool,
      null,
      config({
        benchmark: 1,
        human: { ...config({}).human, full: true },
      }),
    );
    expect(fullQueue).toEqual([
      { item: "a", candidates: [2, 3] },
      { item: "b", candidates: [2] },
      { item: "c", candidates: [2] },
    ]);

    const samples = { random: ["a", "c"], run_id: "r1", progress: {}, targeted: null };
    expect(humanQueueOf(pool, samples, config({ benchmark: 1 }))).toEqual([
      { item: "a", candidates: [2, 3] },
      { item: "c", candidates: [2] },
    ]);
    expect(humanQueueOf(pool, null, config({ benchmark: 1 }))).toBeNull();
    expect(humanQueueOf(null, samples, config({}))).toBeNull();
  });

  it("题单Σ候选／ΣC(k,2)；未开的活动读数归零", () => {
    const queue = [
      { item: "a", candidates: [2, 3] },
      { item: "b", candidates: [2] },
    ];
    expect(humanTotals(queue, pool, config({ benchmark: 1 }))).toEqual({
      dimension: 3,
      pair: 4, // a：池内三成员 C(3,2)=3；b：两成员 C(2,2)=1
    });
    expect(humanTotals(queue, null, config({}))).toEqual({
      dimension: 0,
      pair: 0,
    });
    const off = config({
      human: {
        dimension_manual: false,
        full: false,
        pairwise_manual: false,
        random_enabled: false,
        targeted_enabled: false,
      },
    });
    const progress = activityProgress({
      config: off,
      pool,
      humanQueue: queue,
      manualDimension: 3,
      manualPair: 2,
      judgeDimensionDone: 5,
      judgePairDone: 1,
    });
    expect(progress["human-dim"]).toEqual({ done: 3, total: 0 });
    expect(progress["human-pair"]).toEqual({ done: 2, total: 0 });
    expect(progress["judge-dim"]).toEqual({ done: 5, total: 4 }); // s2(3)+s3(1)
  });
});

describe("页面级状态", () => {
  it("空态→未跑→运行→完成／中断的判定链", () => {
    expect(
      pageStateOf({
        selected: false,
        running: false,
        samplesRunId: null,
        reportCount: 0,
      }),
    ).toBe("empty");
    expect(
      pageStateOf({
        selected: true,
        running: false,
        samplesRunId: null,
        reportCount: 0,
      }),
    ).toBe("fresh");
    expect(
      pageStateOf({
        selected: true,
        running: true,
        samplesRunId: "r1",
        reportCount: 0,
      }),
    ).toBe("running");
    expect(
      pageStateOf({
        selected: true,
        running: false,
        samplesRunId: "r1",
        reportCount: 1,
      }),
    ).toBe("completed");
    expect(
      pageStateOf({
        selected: true,
        running: false,
        samplesRunId: "r1",
        reportCount: 0,
      }),
    ).toBe("interrupted");
  });
});
