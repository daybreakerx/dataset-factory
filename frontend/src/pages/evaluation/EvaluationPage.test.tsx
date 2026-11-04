/**
 * 评测页挂载测试：导航可达、选择链装载与空态、进设置视图的往返。
 * 设置表单的功能测试见 settings/EvalSettings.test.tsx。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { components } from "../../api-types.gen";
import { EvaluationPage } from "./EvaluationPage";

vi.mock("../../api", () => ({
  api: {
    listWorkdirs: vi.fn(),
    listEvalBatches: vi.fn(),
    listBatches: vi.fn().mockResolvedValue([]),
    listStrategies: vi.fn().mockResolvedValue([]),
    createEvalBatch: vi.fn(),
    patchEvalBatch: vi.fn(),
    setBatchBenchmark: vi.fn().mockResolvedValue({}),
  },
}));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.listWorkdirs).mockReset();
  vi.mocked(api.listEvalBatches).mockReset();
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
    // 返回主页面回到概览。
    await user.click(screen.getByRole("button", { name: "返回主页面" }));
    expect(await screen.findByText("还没有打分批次")).toBeInTheDocument();
  });

  it("选中打分批次后显示批次卡与「评测设置」入口", async () => {
    vi.mocked(api.listWorkdirs).mockResolvedValue([
      { id: "wd-1", title: "docci", path: "D:/docci", last_used_at: 0 },
    ]);
    vi.mocked(api.listEvalBatches).mockResolvedValue([
      {
        config: {} as components["schemas"]["EvalConfigPayload"],
        created_at: "",
        description: "",
        id: "e1",
        name: "j1",
        seq: 1,
      },
    ]);
    const user = userEvent.setup();
    render(<EvaluationPage />);
    await user.click(await screen.findByRole("button", { name: "选择打分批次" }));
    await user.click(await screen.findByRole("menuitem", { name: "e1 · j1" }));
    expect(await screen.findByRole("heading", { name: "e1 · j1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "评测设置" })).toBeInTheDocument();
  });
});
