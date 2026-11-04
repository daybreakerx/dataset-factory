/**
 * 报告页测试：五层渲染与显隐（未开模式层位注明）、κ 参考带落位、
 * 对基准胜率、坏例清单、可复现 pills、历史报告切换。
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api";
import type { EvalBatchView } from "../../../api/eval";
import type { components } from "../../../api-types.gen";
import { EvalReportView } from "./EvalReportView";

vi.mock("../../../api", () => ({
  api: {
    getEvalReport: vi.fn(),
  },
}));

const config: components["schemas"]["EvalConfigPayload"] = {
  benchmark: 1,
  candidates: [2, 3],
  dimension_scoring: true,
  dimensions: [
    { name: "场景描述", kind: "score5" },
    { name: "无幻觉", kind: "binary" },
  ],
  human: {
    dimension_manual: true,
    full: false,
    pairwise_manual: false,
    random_enabled: true,
    targeted_enabled: true,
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

const batches = [
  {
    id: "s1",
    seq: 1,
    name: "官方参照",
    benchmark: true,
    active: true,
    created_at: "",
    description: "",
    product_count: 500,
  },
  {
    id: "s2",
    seq: 2,
    name: "4B",
    benchmark: false,
    active: true,
    created_at: "",
    description: "",
    product_count: 500,
  },
  {
    id: "s3",
    seq: 3,
    name: "8B",
    benchmark: false,
    active: true,
    created_at: "",
    description: "",
    product_count: 500,
  },
] as components["schemas"]["BatchView"][];

const REPORT = {
  batch: "e1",
  generated_at: "2026-11-01T00:00:00Z",
  layers: {
    ranking: {
      method: "bradley-terry",
      comparable: true,
      components: [["s1", "s2", "s3"]],
      ranking: [
        { batch: "s3", strength: 0.62, rank: 1, ci: { low: 1, high: 2 } },
        { batch: "s2", strength: 0.38, rank: 2, ci: { low: 1, high: 3 } },
        { batch: "s1", strength: 1.0, rank: 1, ci: { low: 1, high: 1 } },
      ],
      vs_benchmark: { s3: { win_share: 0.6, n: 500 } },
    },
    dimensions: {
      batches: [
        { batch: "s2", mean: 3.82, ci: { low: 3.7, high: 3.95 }, n: 500 },
        { batch: "s3", mean: 4.02, ci: { low: 3.9, high: 4.13 }, n: 500 },
      ],
    },
    trust: {
      landis_koch_bands: [
        { label: "poor", low: -1, high: -0.01 },
        { label: "slight", low: 0, high: 0.2 },
        { label: "fair", low: 0.21, high: 0.4 },
        { label: "moderate", low: 0.41, high: 0.6 },
        { label: "substantial", low: 0.61, high: 0.8 },
        { label: "almost perfect", low: 0.81, high: 1 },
      ],
      judges: {
        "st-1": {
          kappa: [
            {
              dimension: "场景描述",
              kappa: 0.66,
              ci: { low: 0.5, high: 0.78 },
              n: 100,
            },
          ],
          confusion: [
            {
              dimension: "无幻觉",
              counts: { tp: 8, fn: 4, fp: 3, tn: 85 },
              抓中率: { value: 8 / 12, ci: { low: 0.4, high: 0.9 }, n: 12, hits: 8 },
              漏抓率: { value: 4 / 12, ci: { low: 0.1, high: 0.6 }, n: 12, hits: 4 },
              报警查准: { value: 8 / 11, ci: null, n: 11, hits: 8 },
              误报率: null,
            },
          ],
        },
      },
      dual_order_agreement: { value: 1.0, ci: null, n: 6, hits: 6 },
      pairwise_agreement: null,
    },
    badcase: {
      judge_hallucination: { img_0017: ["s2·无幻觉"], img_0100: ["s3·无幻觉"] },
      manual_low_scores: { img_0017·s2: "漏了主体" },
      targeted: {
        items: ["img_0017", "img_0100"],
        precision: { value: 0.8, ci: { low: 0.5, high: 1 }, n: 5, hits: 4 },
      },
    },
    reproducibility: {
      dataset_source: "DOCCI",
      dataset_license: "CC BY 4.0",
      dsf_version: "0.1.0",
      pairs: 3000,
      dual_pairs: 3000,
      calls: 6000,
      planned_calls: 6000,
      judges: [],
      candidates: [],
    },
  },
  report_id: "20261101-000000",
  run_id: "20261101-000000",
  status: "completed",
};

beforeEach(() => {
  vi.mocked(api.getEvalReport).mockReset();
  vi.mocked(api.getEvalReport).mockResolvedValue(REPORT as never);
});

describe("EvalReportView", () => {
  it("五层齐渲染：排名行与基准章、维度均分表、κ 带章、坏例清单、可复现 pills", async () => {
    render(
      <EvalReportView
        wid="wd-1"
        batch={batch}
        batches={batches}
        reports={[
          {
            generated_at: "",
            report_id: "20261101-000000",
            run_id: "r",
            status: "completed",
          },
        ]}
        onBack={vi.fn()}
      />,
    );
    expect(await screen.findByText("① 批次排名")).toBeInTheDocument();
    // 排名行带批次名与基准章；对基准胜率行。
    expect(screen.getAllByText("s3 · 8B").length).toBeGreaterThan(0);
    expect(screen.getByText("基准")).toBeInTheDocument();
    expect(screen.getByText(/s3 · 8B 对基准胜率 60%/)).toBeInTheDocument();
    // 维度层表格。
    expect(screen.getByText("② 维度得分")).toBeInTheDocument();
    expect(screen.getByText("3.82")).toBeInTheDocument();
    // κ 带 substantial 章。
    expect(screen.getByText(/场景描述：κ＝0.66/)).toBeInTheDocument();
    expect(screen.getByText("substantial 0.61–0.8")).toBeInTheDocument();
    // 混淆四读数（误报率 null → 不渲染该行值）。
    expect(screen.getByText(/抓中率：67%/)).toBeInTheDocument();
    expect(screen.getByText(/双序一致率：100%/)).toBeInTheDocument();
    // badcase：定向查准率＋幻觉条目＋人工低分。
    expect(screen.getByText(/定向筛查查准率：80%/)).toBeInTheDocument();
    expect(screen.getByText(/img_0017：s2·无幻觉/)).toBeInTheDocument();
    expect(screen.getByText(/img_0017·s2：漏了主体/)).toBeInTheDocument();
    // 可复现 pills：判定/调用分列。
    expect(screen.getByText(/判定 3000 对（双序 3000）/)).toBeInTheDocument();
    expect(screen.getByText(/调用 6000\/计划 6000/)).toBeInTheDocument();
  });

  it("未开的模式层位注明未运行（只维度评分：排名层不出、注明未运行）", async () => {
    vi.mocked(api.getEvalReport).mockResolvedValue({
      ...REPORT,
      layers: {
        ...REPORT.layers,
        ranking: null,
        trust: { landis_koch_bands: [], judges: undefined },
      },
    } as never);
    render(
      <EvalReportView
        wid="wd-1"
        batch={{ ...batch, config: { ...config, pairwise: false } }}
        batches={batches}
        reports={[
          { generated_at: "", report_id: "r1", run_id: "r", status: "completed" },
        ]}
        onBack={vi.fn()}
      />,
    );
    expect(await screen.findByText("① 批次排名")).toBeInTheDocument();
    expect(screen.getByText("未运行对比模式。")).toBeInTheDocument();
    expect(screen.getByText("② 维度得分")).toBeInTheDocument();
    // 可信度层无人工证据 → 兜底句。
    expect(screen.getByText(/本次没有人工校准数据/)).toBeInTheDocument();
  });

  it("多份历史报告可切换（切换后按新 id 取报告）", async () => {
    const user = userEvent.setup();
    render(
      <EvalReportView
        wid="wd-1"
        batch={batch}
        batches={batches}
        reports={[
          {
            generated_at: "",
            report_id: "20261102-000000",
            run_id: "r2",
            status: "completed",
          },
          {
            generated_at: "",
            report_id: "20261101-000000",
            run_id: "r1",
            status: "completed",
          },
        ]}
        onBack={vi.fn()}
      />,
    );
    // 缺省最新（清单首份）。
    await screen.findByText("① 批次排名");
    expect(api.getEvalReport).toHaveBeenCalledWith("wd-1", "e1", "20261102-000000");

    await user.selectOptions(
      screen.getByRole("combobox", { name: "选择报告" }),
      "20261101-000000",
    );
    expect(api.getEvalReport).toHaveBeenLastCalledWith("wd-1", "e1", "20261101-000000");
  });
});
