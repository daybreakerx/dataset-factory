/**
 * 人工打分侧纯逻辑测试：盲化序的确定性（同素材同序、跨素材不同序、全排列保真）、
 * 任务队列展开、完成判定（低分必填理由）。
 */
import { describe, expect, it } from "vitest";
import { blindOrder, dimensionTasks, isComplete } from "./annotator";

describe("blindOrder", () => {
  it("同素材每次同一顺序（确定性）、保真全排列", () => {
    const entries = [1, 2, 3, 4];
    const first = blindOrder("img_0017", entries);
    const second = blindOrder("img_0017", entries);
    expect(first).toEqual(second);
    expect([...first].sort((a, b) => a - b)).toEqual(entries);
  });

  it("跨素材顺序互不相同（至少存在一对素材不同序）", () => {
    const entries = [1, 2, 3, 4, 5];
    const a = blindOrder("img_0017", entries).join(",");
    const b = blindOrder("img_0076", entries).join(",");
    const c = blindOrder("img_0100", entries).join(",");
    expect(new Set([a, b, c]).size).toBeGreaterThan(1);
  });
});

describe("dimensionTasks", () => {
  it("题单条目按各自候选展开、每素材槽号 1..n 连续", () => {
    const tasks = dimensionTasks([
      { item: "i1", candidates: [2, 3, 4] },
      { item: "i2", candidates: [2] },
    ]);
    expect(tasks).toHaveLength(4);
    const slots = tasks.filter((t) => t.item === "i1").map((t) => t.slot);
    expect([...slots].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(tasks.find((t) => t.item === "i2")?.slot).toBe(1);
    // 真身批次号全部在场（提交用），界面只显示槽号。
    expect(new Set(tasks.map((t) => t.batch))).toEqual(new Set([2, 3, 4]));
  });
});

describe("isComplete", () => {
  const dims = [
    { name: "场景描述", kind: "score5" as const },
    { name: "无幻觉", kind: "binary" as const },
  ];
  it("全维度有值才算完成；低分（≤2）必填理由", () => {
    expect(isComplete(dims, { scores: {}, reason: "" })).toBe(false);
    expect(
      isComplete(dims, { scores: { 场景描述: 4, 无幻觉: "无" }, reason: "" }),
    ).toBe(true);
    expect(
      isComplete(dims, { scores: { 场景描述: 2, 无幻觉: "无" }, reason: "" }),
    ).toBe(false);
    expect(
      isComplete(dims, {
        scores: { 场景描述: 2, 无幻觉: "无" },
        reason: "漏了主体",
      }),
    ).toBe(true);
  });

  it("binary「有」不算低分（理由选填）", () => {
    expect(
      isComplete(dims, { scores: { 场景描述: 4, 无幻觉: "有" }, reason: "" }),
    ).toBe(true);
  });
});
