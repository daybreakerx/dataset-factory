/**
 * judge 条目浏览视图测试：素材清单与搜索、画布头位置与上下条、caption 对照
 * （基准列固定＋候选列、失败占位）。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../../api";
import type { EvalBatchView } from "../../../../api/eval";
import type { components } from "../../../../api-types.gen";
import { JudgeItemsView } from "./JudgeItemsView";

vi.mock("../../../../api", () => ({
  api: {
    readCaption: vi.fn(),
  },
}));

type ItemRowView = components["schemas"]["ItemRowView"];

function row(item: string): ItemRowView {
  return {
    can_retry: true,
    in_retry: false,
    item,
    media: "image",
    name: `${item}.jpg`,
    status: "done",
  } as ItemRowView;
}

const batch: EvalBatchView = {
  config: {
    benchmark: 1,
    candidates: [2, 3],
    dimension_scoring: true,
    dimensions: [],
    human: {
      dimension_manual: false,
      full: false,
      pairwise_manual: false,
      random_enabled: false,
      targeted_enabled: false,
    },
    judges: ["st-1"],
    pairwise: true,
  },
  created_at: "",
  description: "",
  id: "e1",
  name: "j1",
  seq: 1,
};

const batches = [
  {
    id: "s1",
    seq: 1,
    name: "官方参照",
    benchmark: true,
    active: true,
    created_at: "",
    description: "",
    product_count: 3,
  },
  {
    id: "s2",
    seq: 2,
    name: "4B",
    benchmark: false,
    active: true,
    created_at: "",
    description: "",
    product_count: 3,
  },
  {
    id: "s3",
    seq: 3,
    name: "8B",
    benchmark: false,
    active: true,
    created_at: "",
    description: "",
    product_count: 3,
  },
];

beforeEach(() => {
  vi.mocked(api.readCaption).mockReset();
  vi.mocked(api.readCaption).mockImplementation(async (_wid, sN) => `${sN} 的描述`);
});

describe("JudgeItemsView", () => {
  it("左列素材＋画布位置＋caption 对照（基准列带基准章）", async () => {
    render(
      <JudgeItemsView
        wid="wd-1"
        batch={batch}
        batches={batches as components["schemas"]["BatchView"][]}
        samples={null}
        items={[row("img_0017"), row("img_0076"), row("img_0100")]}
        judgeDoneItems={{ dim: new Set(), pair: new Set() }}
      />,
    );
    // 首选第一行。
    expect(await screen.findByText("1 / 3")).toBeInTheDocument();
    expect(screen.getByText("s1 的描述")).toBeInTheDocument();
    expect(screen.getByText("s2 的描述")).toBeInTheDocument();
    expect(screen.getByText("s3 的描述")).toBeInTheDocument();
    expect(screen.getByText("基准")).toBeInTheDocument();
    expect(api.readCaption).toHaveBeenCalledWith("wd-1", "s1", "img_0017");
  });

  it("下一条换素材重读 caption；搜索过滤清单", async () => {
    const user = userEvent.setup();
    render(
      <JudgeItemsView
        wid="wd-1"
        batch={batch}
        batches={batches as components["schemas"]["BatchView"][]}
        samples={null}
        items={[row("img_0017"), row("img_0076")]}
        judgeDoneItems={{ dim: new Set(), pair: new Set() }}
      />,
    );
    await screen.findByText("s1 的描述");

    await user.click(screen.getByRole("button", { name: "下一条" }));
    expect(await screen.findByText("2 / 2")).toBeInTheDocument();
    expect(api.readCaption).toHaveBeenCalledWith("wd-1", "s1", "img_0076");

    await user.type(screen.getByRole("searchbox", { name: "搜索人工样本" }), "0017");
    expect(await screen.findByText("1 / 1")).toBeInTheDocument();
  });

  it("caption 读取失败出占位、不拦其余列", async () => {
    vi.mocked(api.readCaption).mockImplementation(async (_wid, sN) => {
      if (sN === "s2") throw new Error("boom");
      return `${sN} 的描述`;
    });
    render(
      <JudgeItemsView
        wid="wd-1"
        batch={batch}
        batches={batches as components["schemas"]["BatchView"][]}
        samples={null}
        items={[row("img_0017")]}
        judgeDoneItems={{ dim: new Set(), pair: new Set() }}
      />,
    );
    expect(await screen.findByText("该批次暂无描述")).toBeInTheDocument();
    expect(screen.getByText("s1 的描述")).toBeInTheDocument();
  });
});
