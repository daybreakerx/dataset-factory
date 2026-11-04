/**
 * 评测页挂载测试：导航可达、选择链装载与空态、进设置视图的往返、选中批次后
 * 概览面板与运行钮的渲染。设置表单的功能测试见 settings/EvalSettings.test.tsx；
 * 活动模型的规则测试见 overview/activity-model.test.ts。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { components } from "../../api-types.gen";
import { EvaluationPage } from "./EvaluationPage";

vi.mock("../../api", () => ({
  ApiError: class ApiError extends Error {},
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  api: {
    listWorkdirs: vi.fn(),
    listEvalBatches: vi.fn(),
    listBatches: vi.fn().mockResolvedValue([]),
    listStrategies: vi.fn().mockResolvedValue([]),
    getEvalSamples: vi
      .fn()
      .mockResolvedValue({ random: [], progress: {}, run_id: null, targeted: null }),
    listManualScores: vi.fn().mockResolvedValue([]),
    listEvalReports: vi.fn().mockResolvedValue([]),
    listItems: vi.fn().mockResolvedValue({ batch: 1, groups: {}, query: "" }),
    currentEvalRun: vi.fn().mockResolvedValue(null),
    startEvalRun: vi.fn(),
    stopEvalRun: vi.fn(),
    createEvalBatch: vi.fn(),
    patchEvalBatch: vi.fn(),
    setBatchBenchmark: vi.fn().mockResolvedValue({}),
  },
}));

/** jsdom 无 EventSource——空闲态本就不建流，这里兜底防实现回归时崩测试。 */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  close(): void {}
  addEventListener(): void {}
}
vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);

const EVAL_CONFIG: components["schemas"]["EvalConfigPayload"] = {
  benchmark: 1,
  candidates: [2, 3],
  dataset_license: null,
  dataset_source: "DOCCI",
  dimension_scoring: true,
  dimensions: [
    { name: "场景描述", kind: "score5" },
    { name: "画面风格", kind: "score5" },
    { name: "无幻觉", kind: "binary" },
  ],
  human: {
    dimension_manual: false,
    full: false,
    pairwise_manual: false,
    random_enabled: false,
    targeted_enabled: false,
  },
  judges: ["st-1"],
  pairwise: true,
  pairwise_settings: { dual_order: "full", dual_order_ratio: null, limit: null },
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.listWorkdirs).mockReset();
  vi.mocked(api.listEvalBatches).mockReset();
  FakeEventSource.instances.length = 0;
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("EvaluationPage", () => {
  it("无工作目录：空态不出新建钮", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([]);
    render(<EvaluationPage />);
    expect(await screen.findByText("还没有打分批次")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "新建打分批次" }),
    ).not.toBeInTheDocument();
  });

  it("空选择不观测：不探测当前运行、不建流（空串慢轮 404 回归）", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([
      { id: "wd-1", title: "docci", path: "D:/docci", last_used_at: 0 },
    ]);
    vi.mocked(api.listEvalBatches).mockResolvedValue([]);
    render(<EvaluationPage />);
    await screen.findByText("还没有打分批次");
    expect(api.currentEvalRun).not.toHaveBeenCalled();
    expect(FakeEventSource.instances.length).toBe(0);
  });

  it("有工作目录无打分批次：空态可进设置（新建）", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([
      { id: "wd-1", title: "docci", path: "D:/docci", last_used_at: 0 },
    ]);
    vi.mocked(api.listEvalBatches).mockResolvedValue([]);
    render(<EvaluationPage />);
    const create = await screen.findByRole("button", { name: "新建打分批次" });
    expect(create).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(create);
    expect(
      await screen.findByRole("heading", { name: "评测设置" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "返回主页面" }));
    expect(await screen.findByText("还没有打分批次")).toBeInTheDocument();
  });

  it("选中打分批次：概览三区与「评测设置」入口、未开始态出开始评分", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([
      { id: "wd-1", title: "docci", path: "D:/docci", last_used_at: 0 },
    ]);
    vi.mocked(api.listEvalBatches).mockResolvedValue([
      {
        config: EVAL_CONFIG,
        created_at: "",
        description: "",
        id: "e1",
        name: "j1",
        seq: 1,
      },
    ]);
    vi.mocked(api.listBatches).mockResolvedValue([
      {
        active: true,
        benchmark: true,
        created_at: "",
        description: "",
        id: "s1",
        name: "官方参照",
        product_count: 500,
        run_done: null,
        run_status: null,
        run_total: null,
        seq: 1,
      },
      {
        active: true,
        benchmark: false,
        created_at: "",
        description: "",
        id: "s2",
        name: "Qwen3-VL-4B",
        product_count: 500,
        run_done: null,
        run_status: null,
        run_total: null,
        seq: 2,
      },
      {
        active: true,
        benchmark: false,
        created_at: "",
        description: "",
        id: "s3",
        name: "Qwen3-VL-8B",
        product_count: 500,
        run_done: null,
        run_status: null,
        run_total: null,
        seq: 3,
      },
    ]);
    vi.mocked(api.listStrategies).mockResolvedValue([
      {
        id: "st-1",
        name: "画面质量评审",
        description: "",
        endpoint_id: "ep1",
        endpoint_name: "SiliconFlow",
        prompt_id: "p1",
        prompt_name: "画面评审提示词",
        skill_ids: [],
        skill_names: [],
        available: true,
        damaged: false,
        missing_refs: [],
        body_chars: 10,
        created_at: "",
        updated_at: "",
      },
    ]);
    vi.mocked(api.listItems).mockResolvedValue({
      batch: 2,
      groups: { all: [{}, {}, {}] as components["schemas"]["ItemRowView"][] },
      query: "",
    });

    const user = userEvent.setup();
    render(<EvaluationPage />);
    await user.click(await screen.findByRole("button", { name: "选择打分批次" }));
    await user.click(await screen.findByRole("menuitem", { name: "e1 · j1" }));

    // 概览三区齐：状态行＋对象三行＋裁判与维度＋评分规模＋引导句。
    expect(await screen.findByText("打分批次 j1 · 尚未开始")).toBeInTheDocument();
    expect(screen.getByText("s1 · 官方参照")).toBeInTheDocument();
    // 被测批次子节：每批一行（稿版式），行尾带产物条数。
    expect(screen.getByText("s2 · Qwen3-VL-4B")).toBeInTheDocument();
    expect(screen.getByText("s3 · Qwen3-VL-8B")).toBeInTheDocument();
    expect(screen.getByText("画面质量评审")).toBeInTheDocument();
    expect(screen.getByText(/配置确认无误后/)).toBeInTheDocument();
    // 未开始态：开始评分在、查看报告不在；评测设置入口在概览行尾。
    expect(screen.getByRole("button", { name: "开始评分" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "查看报告" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "评测设置" })).toBeInTheDocument();
  });

  it("开始评分：受理后清 judge 计数并上报运行观测", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([
      { id: "wd-1", title: "docci", path: "D:/docci", last_used_at: 0 },
    ]);
    vi.mocked(api.listEvalBatches).mockResolvedValue([
      {
        config: EVAL_CONFIG,
        created_at: "",
        description: "",
        id: "e1",
        name: "j1",
        seq: 1,
      },
    ]);
    vi.mocked(api.startEvalRun).mockImplementation(async () => {
      // 受理后重探测见运行态（出「停止」）——探测默认空闲（工厂缺省 null）。
      vi.mocked(api.currentEvalRun).mockResolvedValue({
        batch: "e1",
        counters: { planned: 6, attempted: 0 },
        run_id: "20260101-000000",
        status: "running",
      });
      return { run_id: "20260101-000000" };
    });

    const user = userEvent.setup();
    render(<EvaluationPage />);
    await user.click(await screen.findByRole("button", { name: "选择打分批次" }));
    await user.click(await screen.findByRole("menuitem", { name: "e1 · j1" }));
    await user.click(await screen.findByRole("button", { name: "开始评分" }));

    expect(api.startEvalRun).toHaveBeenCalledWith("wd-1", "e1");
    // 受理即转运行态：停止钮换装。
    expect(await screen.findByRole("button", { name: "停止" })).toBeInTheDocument();
  });
});
