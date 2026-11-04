/**
 * 活动模型纯逻辑测试：总量推导（对战池／子采样收口／裁判倍数）、进度汇总、
 * 页面级状态判定。
 */
import { describe, expect, it } from "vitest";
import type { components } from "../../../api-types.gen";
import {
  activityProgress,
  humanTotals,
  judgeDimensionTotal,
  judgePairTotal,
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

describe("对战池与对数", () => {
  it("无基准＝候选数；有基准＋1；对数＝C(pool,2)", () => {
    expect(poolSize(config({}))).toBe(3);
    expect(poolSize(config({ benchmark: 1 }))).toBe(4);
    expect(pairsPerItem(config({}))).toBe(3);
    expect(pairsPerItem(config({ benchmark: 1 }))).toBe(6);
  });
});

describe("judge 总量", () => {
  it("维度＝条目×候选×裁判；对比＝对数×裁判（双序不加倍）", () => {
    const base = config({ benchmark: 1 });
    expect(judgeDimensionTotal(500, base)).toBe(1500);
    expect(judgePairTotal(500, base)).toBe(3000);
    expect(judgePairTotal(500, config({ benchmark: 1, judges: ["a", "b"] }))).toBe(
      6000,
    );
  });

  it("子采样上限按对数收口；未开的模式为 0", () => {
    const limited = config({
      benchmark: 1,
      pairwise_settings: { dual_order: "full", dual_order_ratio: null, limit: 100 },
    });
    expect(judgePairTotal(500, limited)).toBe(100);
    expect(judgeDimensionTotal(500, config({ dimension_scoring: false }))).toBe(0);
    expect(judgePairTotal(500, config({ pairwise: false }))).toBe(0);
  });
});

describe("人工总量与进度汇总", () => {
  it("题单并集×候选／×对数；未开的活动读数归零", () => {
    const samples = { random: ["a", "b"], run_id: "r1", progress: {}, targeted: null };
    expect(humanTotals(samples, config({ benchmark: 1 }))).toEqual({
      dimension: 6,
      pair: 12,
    });
    expect(humanTotals(null, config({}))).toEqual({ dimension: 0, pair: 0 });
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
      itemCount: 10,
      config: off,
      samples,
      manualDimension: 3,
      manualPair: 2,
      judgeDimensionDone: 5,
      judgePairDone: 1,
    });
    expect(progress["human-dim"]).toEqual({ done: 3, total: 0 });
    expect(progress["human-pair"]).toEqual({ done: 2, total: 0 });
    expect(progress["judge-dim"]).toEqual({ done: 5, total: 30 });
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
