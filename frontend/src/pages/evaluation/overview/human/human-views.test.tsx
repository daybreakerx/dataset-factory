/**
 * 人工范围弹窗与人工维度打分视图测试：通道互斥与校验、保存 PATCH human、
 * 盲化面板与低分必填、切任务即提交。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../../api";
import type { EvalBatchView, ManualScoreView } from "../../../../api/eval";
import type { components } from "../../../../api-types.gen";
import { HumanDimensionView } from "./HumanDimensionView";
import { HumanRangeDialog } from "./HumanRangeDialog";

vi.mock("../../../../api", () => ({
  ApiError: class ApiError extends Error {},
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  api: {
    readCaption: vi
      .fn()
      .mockImplementation(async (_wid, sN) =>
        sN === "s1" ? "参照的内容" : sN === "s2" ? "候选内容甲" : "候选内容乙",
      ),
    patchEvalBatch: vi.fn(),
    putManualScore: vi.fn().mockResolvedValue({}),
  },
}));

const HUMAN_OFF = {
  dimension_manual: false,
  full: false,
  pairwise_manual: false,
  random_count: null,
  random_enabled: false,
  targeted_count: null,
  targeted_enabled: false,
};

const config: components["schemas"]["EvalConfigPayload"] = {
  benchmark: 1,
  candidates: [2, 3],
  dimension_scoring: true,
  dimensions: [
    { name: "场景描述", kind: "score5" },
    { name: "无幻觉", kind: "binary" },
  ],
  human: {
    ...HUMAN_OFF,
    dimension_manual: true,
    random_enabled: true,
    random_count: 2,
  },
  judges: ["st-1"],
  pairwise: true,
};

const batch: EvalBatchView = {
  config,
  created_at: "",
  description: "",
  id: "e1",
  name: "j1",
  seq: 1,
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.patchEvalBatch).mockReset();
  vi.mocked(api.putManualScore).mockReset();
  vi.mocked(api.putManualScore).mockResolvedValue({
    annotator: "a",
  } as ManualScoreView);
});

describe("HumanRangeDialog", () => {
  it("开随机抽检出题数行；校验失败禁用保存", async () => {
    const user = userEvent.setup();
    render(
      <HumanRangeDialog
        wid="wd-1"
        batch={batch}
        itemCount={5}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const save = screen.getByRole("button", { name: "保存" });
    // 默认带入既有配置（random_count=2）——齐备可存。
    expect(save).toBeEnabled();

    await user.clear(screen.getByRole("spinbutton", { name: "随机抽检题数" }));
    expect(save).toBeDisabled();
    expect(screen.getByText("题数须为 ≥1 的整数，不超素材总数")).toBeInTheDocument();

    await user.type(screen.getByRole("spinbutton", { name: "随机抽检题数" }), "9");
    expect(save).toBeDisabled(); // 超上限 5

    await user.clear(screen.getByRole("spinbutton", { name: "随机抽检题数" }));
    await user.type(screen.getByRole("spinbutton", { name: "随机抽检题数" }), "3");
    expect(save).toBeEnabled();
  });

  it("开全量压掉双通道并隐藏题数行；保存走 PATCH human 全量替换", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    vi.mocked(api.patchEvalBatch).mockResolvedValue(batch);
    render(
      <HumanRangeDialog
        wid="wd-1"
        batch={batch}
        itemCount={5}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByRole("switch", { name: "全量" }));
    expect(
      screen.queryByRole("spinbutton", { name: "随机抽检题数" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/不开人工介入时/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "保存" }));
    const call = vi.mocked(api.patchEvalBatch).mock.calls[0];
    expect(call?.[2].config?.human).toMatchObject({
      full: true,
      random_enabled: false,
      targeted_enabled: false,
      dimension_manual: true,
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("开通道但人工活动全不勾：保存禁用并提示（后端同款规则前置）", async () => {
    const user = userEvent.setup();
    render(
      <HumanRangeDialog
        wid="wd-1"
        batch={batch}
        itemCount={5}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const save = screen.getByRole("button", { name: "保存" });
    expect(save).toBeEnabled();

    await user.click(screen.getByRole("checkbox", { name: /维度人工/ }));
    expect(save).toBeDisabled();
    expect(
      screen.getByText("开了人工通道，至少勾选一种人工活动（维度或对比）"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /维度人工/ }));
    expect(save).toBeEnabled();
  });
});

describe("HumanDimensionView", () => {
  const manual: ManualScoreView[] = [];

  it("盲化呈现：任务行不带批次号、参照栏只标「参照」；低分未填理由不算完成", async () => {
    const user = userEvent.setup();
    render(
      <HumanDimensionView
        wid="wd-1"
        batch={batch}
        sampleQueue={[{ item: "img_0017", candidates: [2, 3] }]}
        manual={manual}
        onManualChanged={vi.fn()}
      />,
    );
    // 任务行＝素材 × 候选（盲化槽号）。
    expect(await screen.findByText(/维度打分_img_0017 · 候选 1/)).toBeInTheDocument();
    expect(screen.getByText(/维度打分_img_0017 · 候选 2/)).toBeInTheDocument();
    expect(screen.getByText("参照")).toBeInTheDocument();
    expect(screen.getByText("参照的内容")).toBeInTheDocument();
    expect(screen.queryByText(/s2|s3/)).not.toBeInTheDocument();

    // 打分：场景描述 2（低分）＋幻觉有——完成判定为否（理由未填）。
    await user.click(screen.getByRole("button", { name: "2" }));
    await user.click(screen.getByRole("button", { name: "有编造" }));
    expect(screen.getByText("填写中 · 已自动保存")).toBeInTheDocument();
    expect(api.putManualScore).not.toHaveBeenCalled();

    await user.type(screen.getByRole("textbox", { name: "理由" }), "漏了主体");
    // 完成瞬间落库（即时静默保存：理由逐键落库，末次为完整载荷）。
    await screen.findByText("已完成 · 已自动保存");
    const calls = vi.mocked(api.putManualScore).mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const payload = calls[calls.length - 1]?.[2];
    expect(payload).toMatchObject({
      item: "img_0017",
      kind: "dimension",
      reason: "漏了主体",
    });
    expect(payload?.scores).toMatchObject({ 场景描述: 2, 无幻觉: "有" });
    expect(typeof payload?.batch).toBe("number");
  });
});
