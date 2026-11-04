/**
 * 产物集提取与概览取数链测试：池成员产物集（status=done＝该批次有 caption）是
 * judge 总量与人工题单的原子输入——与 runner 参评规则对齐（按「素材×批次」逐对
 * 计数）；取数链的刷新语义＝同批次在位换新（不清空，防整页闪空态）、换批次同步
 * 回未知（防旧批次残留误判页面状态）。
 */
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EvalBatchView } from "../../../api/eval";
import type { components } from "../../../api-types.gen";
import { doneStemsOf, useEvalOverviewData } from "./use-eval-overview";

vi.mock("../../../api", () => ({
  ApiError: class ApiError extends Error {},
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  api: {
    listBatches: vi.fn(),
    listStrategies: vi.fn().mockResolvedValue([]),
    getEvalSamples: vi.fn(),
    listManualScores: vi.fn().mockResolvedValue([]),
    listItems: vi.fn(),
  },
}));

type ItemRowView = components["schemas"]["ItemRowView"];
type ItemsView = Awaited<ReturnType<typeof import("../../../api").api.listItems>>;

function view(rows: ItemRowView[]): ItemsView {
  return { batch: 1, groups: { all: rows }, query: "" };
}

function row(item: string, status: ItemRowView["status"]): ItemRowView {
  return {
    can_retry: false,
    in_retry: false,
    item,
    media: "image",
    name: `${item}.png`,
    status,
  };
}

describe("doneStemsOf", () => {
  it("只收 done（有产物）；视图缺失得空集", () => {
    const s1 = view([
      row("cat", "done"),
      row("dog", "queued"),
      row("bird", "done"),
      row("fish", "failed"),
    ]);
    expect([...doneStemsOf(s1)].sort()).toEqual(["bird", "cat"]);
    expect(doneStemsOf(null)).toEqual(new Set());
  });
});

const config: components["schemas"]["EvalConfigPayload"] = {
  benchmark: null,
  candidates: [1],
  dimension_scoring: false,
  dimensions: [],
  human: {
    dimension_manual: false,
    full: false,
    pairwise_manual: false,
    random_enabled: false,
    targeted_enabled: false,
  },
  judges: [],
  pairwise: false,
};

function batchOf(id: string): EvalBatchView {
  return { config, created_at: "", description: "", id, name: id, seq: 1 };
}

describe("useEvalOverviewData 刷新语义", () => {
  it("同批次 revision 刷新不清空旧数据；换批次同步回未知", async () => {
    const apiMod = await import("../../../api");
    const listBatches = vi.mocked(apiMod.api.listBatches);
    const getSamples = vi.mocked(apiMod.api.getEvalSamples);
    const listItems = vi.mocked(apiMod.api.listItems);
    const samplesRun = {
      run_id: "r1",
      random: [{ item: "cat", candidates: [1] }],
      targeted: null,
      progress: {},
    };
    listBatches.mockResolvedValue([]);
    getSamples.mockResolvedValue(samplesRun as never);
    listItems.mockResolvedValue(view([row("cat", "done")]));

    const e1 = batchOf("e1");
    const { result, rerender } = renderHook(
      (props: { batch: EvalBatchView; revision: number }) =>
        useEvalOverviewData("wd", props.batch, props.revision),
      { initialProps: { batch: e1, revision: 0 } },
    );
    await waitFor(() => expect(result.current.data.samples).not.toBeNull());
    expect(result.current.data.itemCount).toBe(1);

    // 同批次刷新（人工落库后）：装载在途期间旧数据保留——不闪空态。
    getSamples.mockReturnValue(new Promise(() => {}) as never);
    rerender({ batch: { ...e1 }, revision: 1 });
    expect(result.current.data.samples).toEqual(samplesRun);
    expect(result.current.data.itemCount).toBe(1);

    // 换批次：同步回未知（旧批次 samples 不得短暂冒充新批次状态）。
    rerender({ batch: batchOf("e2"), revision: 1 });
    expect(result.current.data.samples).toBeNull();
    expect(result.current.data.pool).toBeNull();
  });
});
