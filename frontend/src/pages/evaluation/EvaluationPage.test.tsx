import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type EvalConfigPayload, type EvalSummaryView } from "../../api";
import { EvaluationPage } from "./EvaluationPage";

vi.mock("../../api", () => ({
  api: {
    listWorkdirs: vi.fn(),
    listStrategies: vi.fn(),
    listBatches: vi.fn(),
    getEvalConfig: vi.fn(),
    saveEvalConfig: vi.fn(),
    getEvalRun: vi.fn(),
    startEvalRun: vi.fn(),
    stopEvalRun: vi.fn(),
    getEvalSummary: vi.fn(),
    putManualScore: vi.fn(),
    clearEvalResults: vi.fn(),
  },
}));

vi.mock("../../lib/toast", () => ({
  toast: vi.fn(),
}));

const BASE_CONFIG: EvalConfigPayload = {
  candidates: [1, 2],
  judge_strategy_id: "st-1",
  mode: "both",
  dimensions: [
    { name: "准确性", kind: "score5" },
    { name: "无幻觉", kind: "binary" },
  ],
};

const BASE_SUMMARY: EvalSummaryView = {
  config: BASE_CONFIG,
  run: {
    status: "completed",
    total: 3,
    done: 3,
    failed: 0,
    started_at: "2026-12-15T00:00:00Z",
    finished_at: "2026-12-15T00:01:00Z",
    error: null,
  },
  candidate_summaries: [
    {
      batch_seq: 1,
      batch_name: "批次A",
      ai_dimension_avgs: { 准确性: 4.0, 无幻觉: 1.0 },
      human_dimension_avgs: {},
      ai_overall_avg: 4.0,
      human_overall_avg: null,
      ai_wins: 0,
      ai_losses: 1,
      ai_ties: 0,
      ai_win_rate: 0,
      human_wins: 0,
      human_losses: 0,
      human_ties: 0,
      human_win_rate: null,
      ai_scored_items: 1,
      human_scored_items: 0,
      total_items: 1,
    },
    {
      batch_seq: 2,
      batch_name: "批次B",
      ai_dimension_avgs: { 准确性: 5.0, 无幻觉: 1.0 },
      human_dimension_avgs: {},
      ai_overall_avg: 5.0,
      human_overall_avg: null,
      ai_wins: 1,
      ai_losses: 0,
      ai_ties: 0,
      ai_win_rate: 1,
      human_wins: 0,
      human_losses: 0,
      human_ties: 0,
      human_win_rate: null,
      ai_scored_items: 1,
      human_scored_items: 0,
      total_items: 1,
    },
  ],
  items: [
    {
      item: "img1",
      name: "img1.png",
      media: "image",
      captions: { "1": "A的描述", "2": "B的描述" },
      ai_dimensions: {},
      human_dimensions: {},
      ai_pairwise: [],
      human_pairwise: [],
    },
  ],
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(api.listWorkdirs).mockResolvedValue([
    {
      id: "wd-1",
      title: "示例目录",
      path: "/tmp/demo",
      created_at: "2026-12-15T00:00:00Z",
    },
  ] as never);
  vi.mocked(api.listStrategies).mockResolvedValue([
    { id: "st-1", name: "裁判策略" },
  ] as never);
  vi.mocked(api.listBatches).mockResolvedValue([
    { seq: 1, name: "批次A" },
    { seq: 2, name: "批次B" },
  ] as never);
  vi.mocked(api.getEvalConfig).mockResolvedValue(BASE_CONFIG);
  vi.mocked(api.saveEvalConfig).mockResolvedValue(BASE_CONFIG);
  vi.mocked(api.getEvalRun).mockResolvedValue(BASE_SUMMARY.run);
  vi.mocked(api.startEvalRun).mockResolvedValue({
    ...BASE_SUMMARY.run,
    status: "running",
  });
  vi.mocked(api.stopEvalRun).mockResolvedValue({
    ...BASE_SUMMARY.run,
    status: "interrupted",
  });
  vi.mocked(api.getEvalSummary).mockResolvedValue(BASE_SUMMARY);
  vi.mocked(api.clearEvalResults).mockResolvedValue({
    source: "human",
    removed: 2,
  });
  vi.mocked(api.putManualScore).mockResolvedValue({
    kind: "dimension",
    source: "human",
    item: "img1",
    batch_seq: 1,
    scores: { 准确性: 5, 无幻觉: true },
    reason: "",
    updated_at: "2026-12-15T00:02:00Z",
  });
});

describe("EvaluationPage", () => {
  it("发布工作目录侧栏子列表并渲染实时汇总、启停与清空", async () => {
    const user = userEvent.setup();
    const onSublist = vi.fn();

    render(<EvaluationPage onSidebarSublist={onSublist} />);

    await waitFor(() => {
      expect(screen.getByText("示例目录 · 评测")).toBeTruthy();
    });
    expect(onSublist).toHaveBeenCalled();
    expect(await screen.findByText("s1 · 批次A")).toBeTruthy();
    expect(screen.getByText("s2 · 批次B")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "启动 AI 评测" }));
    expect(api.startEvalRun).toHaveBeenCalledWith("wd-1", { force: false });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "停止评测" })).toBeTruthy();
    });
    await user.click(screen.getByRole("button", { name: "停止评测" }));
    expect(api.stopEvalRun).toHaveBeenCalledWith("wd-1");

    await user.click(screen.getByRole("button", { name: "清空人工结果" }));
    expect(api.clearEvalResults).toHaveBeenCalledWith("wd-1", "human");
  });

  it("支持在配置页保存评测配置，并在人工质检页录入维度与对比打分", async () => {
    const user = userEvent.setup();

    render(<EvaluationPage />);

    await waitFor(() => {
      expect(screen.getByText("示例目录 · 评测")).toBeTruthy();
    });

    // 切换到配置页并保存
    await user.click(screen.getByRole("button", { name: "配置" }));
    await user.click(screen.getByRole("button", { name: "保存配置" }));
    expect(api.saveEvalConfig).toHaveBeenCalledWith("wd-1", BASE_CONFIG);

    // 切换到人工质检页并提交维度打分与两两对比
    await user.click(screen.getByRole("button", { name: "人工质检" }));
    expect(screen.getByText("A的描述")).toBeTruthy();
    expect(screen.getByText("B的描述")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "保存维度打分" }));
    expect(api.putManualScore).toHaveBeenCalledWith(
      "wd-1",
      expect.objectContaining({
        kind: "dimension",
        item: "img1",
        batch_seq: 1,
      }),
    );

    await user.click(screen.getByRole("button", { name: "B 胜" }));
    await user.click(screen.getByRole("button", { name: "保存对比结果" }));
    expect(api.putManualScore).toHaveBeenCalledWith(
      "wd-1",
      expect.objectContaining({
        kind: "pairwise",
        item: "img1",
        pair_a: 1,
        pair_b: 2,
        winner: "b",
      }),
    );
  });
});
