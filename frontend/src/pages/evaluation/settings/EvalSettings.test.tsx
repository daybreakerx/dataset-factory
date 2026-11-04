/**
 * 评测设置页测试：六卡渲染、模式联动显隐、解禁判定与保存流（新建 POST＋
 * 基准位同步／编辑 PATCH 配置全量替换＋human 携带）。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api";
import type { components } from "../../../api-types.gen";
import { EvalSettings } from "./EvalSettings";

vi.mock("../../../api", () => ({
  ApiError: class ApiError extends Error {},
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  api: {
    listBatches: vi.fn(),
    listStrategies: vi.fn(),
    createEvalBatch: vi.fn(),
    patchEvalBatch: vi.fn(),
    setBatchBenchmark: vi.fn().mockResolvedValue({}),
  },
}));

type BatchView = components["schemas"]["BatchView"];

function batch(partial: Partial<BatchView> & { id: string; seq: number }): BatchView {
  return {
    ...partial,
    active: partial.active ?? true,
    benchmark: partial.benchmark ?? false,
    created_at: partial.created_at ?? "",
    description: partial.description ?? "",
    name: partial.name ?? `批次 ${partial.seq}`,
    product_count: partial.product_count ?? 500,
  };
}

const batches = [
  batch({ id: "s1", seq: 1, name: "官方参照", benchmark: true }),
  batch({ id: "s2", seq: 2, name: "Qwen3-VL-4B" }),
  batch({ id: "s3", seq: 3, name: "Qwen3-VL-8B" }),
];

const strategies = [
  {
    id: "st-1",
    name: "画面质量评审",
    description: "",
    endpoint_id: "e1",
    endpoint_name: "SiliconFlow · Qwen3-VL-32B",
    prompt_id: "p1",
    prompt_name: "画面评审提示词",
    skill_ids: ["k1"],
    skill_names: ["画面质量评判"],
    available: true,
    damaged: false,
    missing_refs: [],
    body_chars: 10,
    created_at: "",
    updated_at: "",
  },
];

function renderSettings(props?: Partial<Parameters<typeof EvalSettings>[0]>) {
  return render(
    <EvalSettings
      wid="wd-1"
      batch={null}
      existing={[]}
      onBack={vi.fn()}
      onSaved={vi.fn()}
      {...props}
    />,
  );
}

beforeEach(() => {
  vi.mocked(api.listBatches).mockResolvedValue(batches);
  vi.mocked(api.listStrategies).mockResolvedValue(strategies);
  vi.mocked(api.createEvalBatch).mockReset();
  vi.mocked(api.patchEvalBatch).mockReset();
  vi.mocked(api.setBatchBenchmark).mockReset();
});

describe("EvalSettings", () => {
  it("渲染六卡（默认两者都评：维度与对比排名都在）", async () => {
    renderSettings();
    expect(
      await screen.findByRole("heading", { name: "评测模式" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "评测对象" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "裁判配置" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "评分维度与 Schema" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "对比排名" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "报告口径" })).toBeInTheDocument();
    // 预设三维度带「预设」章，Schema 预览随维度现拼。
    expect(screen.getAllByText("预设")).toHaveLength(3);
    expect(screen.getAllByText("场景描述").length).toBeGreaterThan(0);
    expect(screen.getByText("Schema 预览（自动派生）")).toBeInTheDocument();
  });

  it("模式联动：只对比排名藏维度卡，只维度评分藏对比排名卡", async () => {
    const user = userEvent.setup();
    renderSettings();
    await screen.findByRole("heading", { name: "评测对象" });

    await user.click(screen.getByRole("tab", { name: "对比排名" }));
    expect(
      screen.queryByRole("heading", { name: "评分维度与 Schema" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "对比排名" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "维度评分" }));
    expect(screen.queryByRole("heading", { name: "对比排名" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "评分维度与 Schema" }),
    ).toBeInTheDocument();
  });

  it("新建：填齐被测与裁判后解禁，保存走 POST 且同步基准位", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    vi.mocked(api.createEvalBatch).mockResolvedValue({
      config: {} as components["schemas"]["EvalConfigPayload"],
      created_at: "",
      description: "",
      id: "e1",
      name: "j1",
      seq: 1,
    });
    renderSettings({ onSaved, existing: [] });
    await screen.findByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ });

    // 未齐备：保存禁用。
    const save = screen.getByRole("button", { name: "保存" });
    expect(save).toBeDisabled();

    // 选裁判策略（第一组）。
    await user.click(screen.getByRole("button", { name: "裁判策略" }));
    await user.click(await screen.findByRole("menuitem", { name: /画面质量评审/ }));
    // 组成三行随选择呈现。
    expect(screen.getAllByText("SiliconFlow · Qwen3-VL-32B").length).toBeGreaterThan(0);

    // 勾选被测 s2（s1 已是基准位、不可勾）。
    expect(screen.getByRole("checkbox", { name: /s1 · 官方参照/ })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ }));

    expect(save).toBeEnabled();
    await user.click(save);

    expect(api.createEvalBatch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createEvalBatch).mock.calls[0]?.[1]).toMatchObject({
      name: "j1",
      config: {
        candidates: [2],
        judges: ["st-1"],
        dimension_scoring: true,
        pairwise: true,
      },
    });
    // 基准位不变（s1 本来就是基准）→ 不动 flag。
    expect(api.setBatchBenchmark).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("新建选了新基准：保存后置位（不复位旧基准位）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createEvalBatch).mockResolvedValue({
      config: {} as components["schemas"]["EvalConfigPayload"],
      created_at: "",
      description: "",
      id: "e1",
      name: "j1",
      seq: 1,
    });
    renderSettings();
    await screen.findByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ });

    await user.click(screen.getByRole("button", { name: /基准批次/ }));
    await user.click(await screen.findByRole("menuitem", { name: /s3 · Qwen3-VL-8B/ }));
    await user.click(screen.getByRole("button", { name: "裁判策略" }));
    await user.click(await screen.findByRole("menuitem", { name: /画面质量评审/ }));
    await user.click(screen.getByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ }));

    await user.click(screen.getByRole("button", { name: "保存" }));
    const payload = vi.mocked(api.createEvalBatch).mock.calls[0]?.[1];
    expect(payload?.config.benchmark).toBe(3);
    expect(api.setBatchBenchmark).toHaveBeenCalledTimes(1);
    expect(api.setBatchBenchmark).toHaveBeenCalledWith("wd-1", "s3", true);
  });

  it("编辑：带入既有配置，保存走 PATCH 全量替换并携带 human", async () => {
    const user = userEvent.setup();
    const human = {
      dimension_manual: true,
      full: false,
      pairwise_manual: false,
      random_count: 100,
      random_enabled: true,
      targeted_enabled: false,
    };
    const config = {
      benchmark: 1,
      candidates: [2],
      dataset_license: null,
      dataset_source: "DOCCI",
      dimension_scoring: true,
      dimensions: [{ name: "场景描述", kind: "score5" as const }],
      human,
      judges: ["st-1"],
      pairwise: true,
      pairwise_settings: {
        dual_order: "full" as const,
        dual_order_ratio: null,
        limit: null,
      },
    };
    vi.mocked(api.patchEvalBatch).mockResolvedValue({
      config,
      created_at: "",
      description: "",
      id: "e1",
      name: "j1",
      seq: 1,
    });
    renderSettings({
      batch: { config, created_at: "", description: "", id: "e1", name: "j1", seq: 1 },
    });

    // 编辑态带入：保存直接可点（配置齐备）。
    const save = await screen.findByRole("button", { name: "保存" });
    expect(save).toBeEnabled();
    await user.click(save);

    expect(api.patchEvalBatch).toHaveBeenCalledTimes(1);
    const call = vi.mocked(api.patchEvalBatch).mock.calls[0];
    expect(call?.[0]).toBe("wd-1");
    expect(call?.[1]).toBe("e1");
    expect(call?.[2].config?.human).toEqual(human);
    expect(call?.[2].config?.dataset_source).toBe("DOCCI");
    expect(api.createEvalBatch).not.toHaveBeenCalled();
  });

  it("保存失败：头行消息槽报错、留在本页", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    vi.mocked(api.createEvalBatch).mockRejectedValue(new Error("配置不合法"));
    renderSettings({ onSaved });
    await screen.findByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ });

    await user.click(screen.getByRole("button", { name: "裁判策略" }));
    await user.click(await screen.findByRole("menuitem", { name: /画面质量评审/ }));
    await user.click(screen.getByRole("checkbox", { name: /s2 · Qwen3-VL-4B/ }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("配置不合法");
    expect(onSaved).not.toHaveBeenCalled();
  });
});
