import { render, screen, waitFor, within } from "@testing-library/react";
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
  low_score_threshold: 3.5,
};

const BASE_SUMMARY: EvalSummaryView = {
  config: BASE_CONFIG,
  run: {
    status: "completed",
    total: 4,
    done: 4,
    failed: 0,
    started_at: "2026-12-15T00:00:00Z",
    finished_at: "2026-12-15T00:01:00Z",
    error: null,
  },
  candidate_summaries: [
    {
      batch_seq: 1,
      batch_name: "批次A",
      ai_dimension_avgs: { 准确性: 4.0, 无幻觉: 0.5 },
      human_dimension_avgs: { 准确性: 3.5, 无幻觉: 1.0 },
      ai_overall_avg: 4.0,
      human_overall_avg: null,
      ai_wins: 0,
      ai_losses: 1,
      ai_ties: 1,
      ai_win_rate: 0,
      human_wins: 0,
      human_losses: 0,
      human_ties: 0,
      human_win_rate: null,
      ai_scored_items: 2,
      human_scored_items: 0,
      total_items: 2,
    },
    {
      batch_seq: 2,
      batch_name: "批次B",
      ai_dimension_avgs: { 准确性: 5.0, 无幻觉: 1.0 },
      human_dimension_avgs: { 准确性: 4.5, 无幻觉: 1.0 },
      ai_overall_avg: 5.0,
      human_overall_avg: null,
      ai_wins: 1,
      ai_losses: 0,
      ai_ties: 1,
      ai_win_rate: 0.5,
      human_wins: 0,
      human_losses: 0,
      human_ties: 0,
      human_win_rate: null,
      ai_scored_items: 2,
      human_scored_items: 0,
      total_items: 2,
    },
  ],
  reviewed_count: 0,
  low_score_count: 0,
  pending_review_count: 0,
  adopted_count: 0,
  items: [
    {
      item: "img1",
      name: "img1.png",
      media: "image",
      captions: { "1": "A的描述1", "2": "B的描述1" },
      ai_dimensions: {
        "1": {
          scores: { 准确性: 4, 无幻觉: true },
          reason: "AI认为A较准确",
          updated_at: "2026-12-15T00:00:30Z",
        },
      },
      human_dimensions: {},
      ai_pairwise: [
        {
          pair_a: 1,
          pair_b: 2,
          winner: "b",
          reason: "B细节更丰富",
          updated_at: "2026-12-15T00:00:40Z",
        },
      ],
      human_pairwise: [],
      reviewed: false,
      adopted_seq: null,
      note: "",
      low_score: false,
    },
    {
      item: "img2",
      name: "img2.png",
      media: "image",
      captions: { "1": "A的描述2", "2": "B的描述2" },
      ai_dimensions: {},
      human_dimensions: {
        "1": {
          scores: { 准确性: 5, 无幻觉: true },
          reason: "人工已复核",
          updated_at: "2026-12-15T00:01:30Z",
        },
      },
      ai_pairwise: [],
      human_pairwise: [],
      reviewed: false,
      adopted_seq: null,
      note: "",
      low_score: false,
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
    { seq: 1, name: "批次A", product_count: 2 },
    { seq: 2, name: "批次B", product_count: 2 },
  ] as never);
  vi.mocked(api.getEvalConfig).mockResolvedValue(BASE_CONFIG);
  vi.mocked(api.saveEvalConfig).mockResolvedValue(BASE_CONFIG);
  vi.mocked(api.getEvalRun).mockResolvedValue(BASE_SUMMARY.run);
  vi.mocked(api.startEvalRun).mockResolvedValue({
    ...BASE_SUMMARY.run,
    status: "running",
    done: 1,
    total: 4,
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
  it("渲染紧凑顶栏、汇总概览 KPI/领先徽标/维度条，并支持启停与二次确认清空", async () => {
    const user = userEvent.setup();
    const onSublist = vi.fn();

    render(<EvaluationPage onSidebarSublist={onSublist} />);

    await waitFor(() => {
      expect(screen.getByText("示例目录")).toBeTruthy();
    });
    expect(onSublist).toHaveBeenCalled();
    expect(screen.getByText("2 个候选批次 · 维度+对比 · 裁判：裁判策略")).toBeTruthy();

    // 候选对比排行与领先徽标
    expect(screen.getByText("批次A")).toBeTruthy();
    expect(screen.getByText("批次B")).toBeTruthy();
    expect(screen.getByText("领先")).toBeTruthy();

    // 维度横向对比条切换 AI / 人工
    expect(screen.getByText("4.00 / 5")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "人工评分" }));
    expect(screen.getByText("3.50 / 5")).toBeTruthy();

    // 启动 AI 评测 & 停止评测
    await user.click(screen.getByRole("button", { name: "启动 AI 评测" }));
    expect(api.startEvalRun).toHaveBeenCalledWith("wd-1", { force: false });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "停止评测" })).toBeTruthy();
    });
    await user.click(screen.getByRole("button", { name: "停止评测" }));
    expect(api.stopEvalRun).toHaveBeenCalledWith("wd-1");

    // 清空人工结果走二次确认弹窗
    await user.click(screen.getByRole("button", { name: "清空结果" }));
    await user.click(screen.getByRole("menuitem", { name: "清空人工" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("清空人工质检结果？")).toBeTruthy();
    expect(api.clearEvalResults).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "确认清空人工" }));
    expect(api.clearEvalResults).toHaveBeenCalledWith("wd-1", "human");
  });

  it("未配置候选批次时展示引导空态，并支持在配置弹窗中使用预设与校验脏态", async () => {
    const user = userEvent.setup();
    const emptyConfig: EvalConfigPayload = {
      candidates: [],
      judge_strategy_id: null,
      mode: "dimension",
      dimensions: [],
      low_score_threshold: 3.5,
    };
    vi.mocked(api.getEvalConfig).mockResolvedValue(emptyConfig);
    vi.mocked(api.getEvalSummary).mockResolvedValue({
      ...BASE_SUMMARY,
      config: emptyConfig,
      candidate_summaries: [],
      run: { ...BASE_SUMMARY.run, status: "idle", done: 0, total: 0 },
    });
    vi.mocked(api.getEvalRun).mockResolvedValue({
      ...BASE_SUMMARY.run,
      status: "idle",
      done: 0,
      total: 0,
    });

    render(<EvaluationPage />);

    expect(await screen.findByText("配置评测方案以开始质检与对比")).toBeTruthy();
    // 未配置时启动 AI 评测按钮禁用
    expect(
      screen.getByRole("button", { name: "启动 AI 评测" }).hasAttribute("disabled"),
    ).toBe(true);

    // 打开配置弹窗
    await user.click(screen.getByRole("button", { name: "配置评测方案" }));
    const dialog = screen.getByRole("dialog");
    const saveBtn = within(dialog).getByRole("button", { name: "保存配置" });
    // 无改动且无维度时保存置灰
    expect(saveBtn.hasAttribute("disabled")).toBe(true);

    // 勾选 1 个候选并切换到「两两对比」应触发至少 2 候选校验提示
    await user.click(within(dialog).getByText("批次A"));
    await user.click(within(dialog).getByText("两两对比"));
    expect(
      within(dialog).getByText("包含两两对比模式时至少需要选择 2 个候选批次"),
    ).toBeTruthy();
    expect(saveBtn.hasAttribute("disabled")).toBe(true);

    // 勾选第 2 个候选 + 切回「维度 + 对比」+ 点击快捷预设胶囊
    await user.click(within(dialog).getByText("批次B"));
    await user.click(within(dialog).getByText("维度 + 对比"));
    await user.click(within(dialog).getByRole("button", { name: "描述准确 (1-5)" }));
    expect(saveBtn.hasAttribute("disabled")).toBe(false);

    await user.click(saveBtn);
    expect(api.saveEvalConfig).toHaveBeenCalledWith("wd-1", {
      candidates: [1, 2],
      judge_strategy_id: null,
      mode: "both",
      dimensions: [{ name: "描述准确", kind: "score5" }],
      low_score_threshold: 3.5,
    });
  });

  it("支持从汇总明细点击跳转逐条质检、点选打分保存并下一条、两两对比与键盘切条", async () => {
    const user = userEvent.setup();

    render(<EvaluationPage />);

    await waitFor(() => {
      expect(screen.getByText("img1.png")).toBeTruthy();
    });

    // 点击素材明细行跳转至「逐条质检」
    await user.click(screen.getByRole("button", { name: /img1\.png/ }));

    // 验证媒体预览与 AI 参考条
    expect(screen.getByRole("button", { name: "查看大图 img1.png" })).toBeTruthy();
    expect(screen.getByText("A的描述1")).toBeTruthy();
    expect(screen.getByText("AI认为A较准确")).toBeTruthy();

    // 1-5 大颗粒点选按钮 + 保存并下一条
    await user.click(screen.getByRole("button", { name: "准确性 5 分" }));
    await user.click(screen.getByRole("button", { name: "无幻觉 否" }));
    await user.click(screen.getByRole("button", { name: "保存并下一条" }));

    expect(api.putManualScore).toHaveBeenCalledWith(
      "wd-1",
      expect.objectContaining({
        kind: "dimension",
        item: "img1",
        batch_seq: 1,
        scores: { 准确性: 5, 无幻觉: false },
      }),
    );

    // 自动跳到下一条 img2.png
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "查看大图 img2.png" })).toBeTruthy();
    });

    // 键盘 ArrowLeft 切回 img1.png
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "查看大图 img1.png" })).toBeTruthy();
    });

    // 切换到两两对比面板并提交判定
    await user.click(screen.getByRole("tab", { name: "两两对比" }));
    expect(screen.getByText("B细节更丰富")).toBeTruthy();
    expect(screen.getByText("B的描述1")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "B 更好" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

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
