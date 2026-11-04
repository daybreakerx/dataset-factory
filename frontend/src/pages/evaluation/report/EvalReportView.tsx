/**
 * 评测报告页（14 页稿）：五层结构——① 批次排名（BT 强度条＋名次区间＋对基准
 * 胜率）② 维度得分（各批次均分±CI）③ 裁判可信度（κ＋Landis-Koch 参考带、
 * 幻觉混淆四读数、双序/对比一致率——只列本次实际有的证据）④ badcase（judge
 * 幻觉清单＋人工低分清单＋定向查准率）⑤ 可复现信息（来源与许可、判定/调用
 * 分列）。层显隐按启用的评测模式：未开的层整块不渲染、层位注明未运行。
 *
 * 与稿的两处 v1 差异（随报告稿走查对齐）：② 后端只出各维度合并的批次均分
 * （逐维度分列无 API）；「样本不足」标注阈值未定（v1 全读数随附 n，不做门槛
 * 判定——「只展示、不判定」口径）。
 */
import { ArrowLeftIcon, DownloadIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../api";
import type {
  EvalBatchView,
  EvalReportView as EvalReportFull,
} from "../../../api/eval";
import type { components } from "../../../api-types.gen";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import {
  ciText,
  kappaBand,
  layerOf,
  numberText,
  percentText,
  type Readout,
  readoutText,
} from "./report-format";

type BatchView = components["schemas"]["BatchView"];
type EvalReportSummaryView = components["schemas"]["EvalReportSummaryView"];

interface Props {
  wid: string;
  batch: EvalBatchView;
  batches: BatchView[];
  /** 报告清单（最新在前）；缺省看最新一份，可切换历史报告。 */
  reports: EvalReportSummaryView[];
  onBack: () => void;
}

export function EvalReportView({ wid, batch, batches, reports, onBack }: Props) {
  const [reportId, setReportId] = useState(reports[0]?.report_id ?? null);
  const [report, setReport] = useState<EvalReportFull | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (reportId === null) {
      setReport(null);
      return;
    }
    let cancelled = false;
    api
      .getEvalReport(wid, batch.id, reportId)
      .then((view) => {
        if (!cancelled) {
          setReport(view);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setReport(null);
          setError(errorMessage(reason));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [wid, batch.id, reportId]);

  const batchNames = (id: string): string => {
    const entry = batches.find((item) => item.id === id);
    return entry === undefined ? id : `${entry.id} · ${entry.name}`;
  };
  const benchmarkId =
    batch.config.benchmark === null || batch.config.benchmark === undefined
      ? null
      : `s${batch.config.benchmark}`;

  function exportJson(): void {
    if (report === null) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `eval-report-${batch.id}-${report.report_id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const ranking = layerOf(report?.layers, "ranking");
  const dimensions = layerOf(report?.layers, "dimensions");
  const trust = layerOf(report?.layers, "trust");
  const badcase = layerOf(report?.layers, "badcase");
  const repro = layerOf(report?.layers, "reproducibility");

  return (
    <section className="h-full overflow-y-auto px-6 pt-4 pb-6" aria-label="评测报告">
      <header className="mb-4 flex items-center gap-3">
        <Button variant="ghost" size="lg" aria-label="返回主页面" onClick={onBack}>
          <ArrowLeftIcon />
          返回主页面
        </Button>
        <h1 className="shrink-0 text-t-xl font-medium leading-(--lh-tight) text-text-1">
          评测报告
        </h1>
        {reports.length > 0 && (
          <span className="rounded-full border border-border bg-card px-3 py-1 text-t-sm text-text-2">
            {batch.id} · {batch.name} · {reportId === null ? "未选报告" : reportId}
          </span>
        )}
        {reports.length > 1 && (
          <label className="flex items-center gap-2 text-t-sm text-n-500">
            历史报告
            <select
              aria-label="选择报告"
              className="h-(--h-sm) rounded-md border border-input bg-card px-2 text-t-sm text-text-2"
              value={reportId ?? ""}
              onChange={(event) => setReportId(event.currentTarget.value)}
            >
              {reports.map((entry) => (
                <option key={entry.report_id} value={entry.report_id}>
                  {entry.report_id}（{entry.status ?? "—"}）
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="flex-1" />
        <Button
          variant="default"
          size="lg"
          disabled={report === null}
          onClick={exportJson}
        >
          <DownloadIcon />
          导出报告
        </Button>
        <Button
          variant="ghost"
          size="lg"
          disabled={report === null}
          onClick={() => {
            void navigator.clipboard
              .writeText(JSON.stringify(report, null, 2))
              .catch(() => undefined);
          }}
        >
          复制报告
        </Button>
      </header>
      {error !== "" && (
        <p role="alert" className="mb-4 text-t-sm text-bad-ink">
          {error}
        </p>
      )}
      {report === null && error === "" && (
        <p className="text-t-sm text-n-500">正在读取报告…</p>
      )}
      {report !== null && (
        <div className="flex flex-col gap-4">
          <RankingLayer
            layer={ranking}
            enabled={batch.config.pairwise}
            benchmarkId={benchmarkId}
            batchNames={batchNames}
          />
          <DimensionsLayer
            layer={dimensions}
            enabled={batch.config.dimension_scoring}
            benchmarkId={benchmarkId}
            batchNames={batchNames}
          />
          <TrustLayer layer={trust} judges={batch.config.judges} />
          <BadcaseLayer layer={badcase} />
          <ReproLayer layer={repro} batch={batch} />
        </div>
      )}
    </section>
  );
}

function LayerShell({
  title,
  subtitle,
  children,
  note,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  note?: string;
}) {
  return (
    <section className="flex flex-col gap-2 border-b border-border pb-4 last:border-b-0 last:pb-0">
      <div className="flex items-baseline gap-3">
        <h2 className="text-t-md font-medium text-text-1">{title}</h2>
        {subtitle !== undefined && (
          <span className="min-w-0 flex-1 truncate text-t-xs text-n-400">
            {subtitle}
          </span>
        )}
      </div>
      {children === undefined || children === null ? (
        <p className="text-t-sm text-n-500">{note ?? "本次未运行。"}</p>
      ) : (
        children
      )}
    </section>
  );
}

function RankingLayer({
  layer,
  enabled,
  benchmarkId,
  batchNames,
}: {
  layer: ReturnType<typeof layerOf<"ranking">>;
  enabled: boolean;
  benchmarkId: string | null;
  batchNames: (id: string) => string;
}) {
  if (!enabled) {
    return (
      <LayerShell
        title="批次排名"
        subtitle="Bradley-Terry 强度 · 名次区间"
        note="未运行对比模式。"
      />
    );
  }
  if (layer === null) {
    return (
      <LayerShell
        title="批次排名"
        subtitle="Bradley-Terry 强度 · 名次区间"
        note="本次没有对局数据。"
      />
    );
  }
  const sorted = [...layer.ranking].sort((a, b) => a.rank - b.rank);
  const maxStrength = Math.max(...layer.ranking.map((row) => row.strength), 0.0001);
  return (
    <LayerShell title="批次排名" subtitle="Bradley-Terry 强度 · 名次区间">
      {!layer.comparable && (
        <p className="text-t-sm text-warn-ink">
          对局图分成多个连通分量，跨分量名次不可比（下列名次仅分量内有效）。
        </p>
      )}
      <div className="flex flex-col gap-2">
        {sorted.map((row) => (
          <div key={row.batch} className="flex min-w-0 items-center gap-3">
            <span className="w-6 shrink-0 text-t-sm text-n-500">{row.rank}</span>
            <span
              className="min-w-0 flex-1 truncate text-t-sm text-text-2"
              title={batchNames(row.batch)}
            >
              {batchNames(row.batch)}
              {row.batch === benchmarkId && (
                <span className="ml-2 rounded-full bg-info-bg px-2 py-0.5 text-t-xs font-medium text-info-ink">
                  基准
                </span>
              )}
            </span>
            <span className="h-2 w-32 shrink-0 rounded-full bg-muted">
              <span
                className={cn(
                  "block h-2 rounded-full",
                  row.batch === benchmarkId ? "bg-n-250" : "bg-primary",
                )}
                style={{ width: `${Math.max((row.strength / maxStrength) * 100, 4)}%` }}
              />
            </span>
            <span className="w-14 shrink-0 text-right text-t-sm text-text-1">
              {numberText(row.strength, 3)}
            </span>
            <span className="w-24 shrink-0 text-right text-t-sm text-n-500">
              {ciText(row.ci, 1)}
            </span>
          </div>
        ))}
      </div>
      {layer.vs_benchmark !== null && (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          {Object.entries(layer.vs_benchmark).map(([candidate, stat]) => (
            <p key={candidate} className="text-t-sm text-text-3">
              {batchNames(candidate)} 对基准胜率 {percentText(stat.win_share)}（{stat.n}{" "}
              对）
            </p>
          ))}
        </div>
      )}
    </LayerShell>
  );
}

function DimensionsLayer({
  layer,
  enabled,
  benchmarkId,
  batchNames,
}: {
  layer: ReturnType<typeof layerOf<"dimensions">>;
  enabled: boolean;
  benchmarkId: string | null;
  batchNames: (id: string) => string;
}) {
  if (!enabled) {
    return (
      <LayerShell
        title="维度得分"
        subtitle="各批次均分与置信区间"
        note="未运行维度模式。"
      />
    );
  }
  if (layer === null) {
    return (
      <LayerShell
        title="维度得分"
        subtitle="各批次均分与置信区间"
        note="本次没有维度评分数据。"
      />
    );
  }
  return (
    <LayerShell title="维度得分" subtitle="各批次均分与置信区间">
      {/* v1 口径：各维度合并的批次均分±CI（逐维度分列随条目级端点走查）。 */}
      <table className="w-full text-left text-t-sm">
        <thead>
          <tr className="border-b border-border text-n-500">
            <th className="py-1 font-normal">批次</th>
            <th className="py-1 font-normal">均分（各维度合并）</th>
            <th className="py-1 font-normal">区间（5–95 分位）</th>
            <th className="py-1 font-normal">条目数</th>
          </tr>
        </thead>
        <tbody>
          {layer.batches.map((row) => (
            <tr
              key={row.batch}
              className={cn(
                "border-b border-border last:border-b-0",
                row.batch === benchmarkId && "text-n-500",
              )}
            >
              <td className="py-1.5">{batchNames(row.batch)}</td>
              <td className="py-1.5">{numberText(row.mean)}</td>
              <td className="py-1.5">{ciText(row.ci)}</td>
              <td className="py-1.5">{row.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-t-xs text-n-500">
        排名层与维度层不加权合成单一总分；两层结论冲突时以各自读数为准、显式对照。
      </p>
    </LayerShell>
  );
}

function KappaRow({
  kappa,
  bands,
}: {
  kappa: {
    dimension: string;
    kappa: number | null;
    ci: { low: number; high: number } | null;
    n: number;
  };
  bands: { label: string; low: number; high: number }[];
}) {
  const band = kappa.kappa === null ? null : kappaBand(kappa.kappa, bands);
  return (
    <p className="text-t-sm text-text-3">
      {kappa.dimension}：κ＝{numberText(kappa.kappa)}
      {kappa.ci !== null ? `（${ciText(kappa.ci)}，n=${kappa.n}）` : `（n=${kappa.n}）`}
      {band !== null && (
        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-t-xs font-medium text-text-2">
          {band.label} {band.low}–{band.high}
        </span>
      )}
    </p>
  );
}

function TrustLayer({
  layer,
  judges,
}: {
  layer: ReturnType<typeof layerOf<"trust">>;
  judges: string[];
}) {
  if (layer === null) {
    return <LayerShell title="可信度" note="本次没有可信度数据。" />;
  }
  const bands = layer.landis_koch_bands ?? [];
  const judgeEntries = Object.entries(layer.judges ?? {});
  return (
    <LayerShell title="可信度" subtitle="κ 与一致率——只列本次实际有的证据">
      {judgeEntries.length === 0 && (
        <p className="text-t-sm text-n-500">
          本次没有人工校准数据——只呈现裁判配置快照（见⑤层）；工具不跟踪裁判验没验过。
        </p>
      )}
      {judgeEntries.map(([judgeId, data]) => (
        <div key={judgeId} className="flex flex-col gap-1">
          <p className="text-t-sm font-medium text-text-1">
            {judges.includes(judgeId) ? `裁判 ${judgeId}` : judgeId}
          </p>
          {data.kappa.map((kappa) => (
            <KappaRow key={kappa.dimension} kappa={kappa} bands={bands} />
          ))}
          {data.confusion.map((confusion) => (
            <div key={confusion.dimension} className="flex flex-col gap-0.5">
              <p className="text-t-sm font-medium text-text-2">
                {confusion.dimension}（judge 报警 vs 人工）
              </p>
              {(
                [
                  ["抓中率", confusion.抓中率],
                  ["漏抓率", confusion.漏抓率],
                  ["报警查准", confusion.报警查准],
                  ["误报率", confusion.误报率],
                ] as const
              ).map(([label, readout]) => (
                <p key={label} className="text-t-sm text-text-3">
                  {label}：{readoutText(readout as Readout | null)}
                </p>
              ))}
            </div>
          ))}
        </div>
      ))}
      {layer.dual_order_agreement != null && (
        <p className="text-t-sm text-text-3">
          双序一致率：{readoutText(layer.dual_order_agreement as Readout)}
        </p>
      )}
      {layer.pairwise_agreement != null && (
        <p className="text-t-sm text-text-3">
          对比评估一致率（人机同题胜负一致）：
          {readoutText(layer.pairwise_agreement as Readout)}
        </p>
      )}
      <p className="text-t-xs text-n-500">
        读数只展示、不判定（不设门槛）；采信程度由你自判。
      </p>
    </LayerShell>
  );
}

function BadcaseLayer({ layer }: { layer: ReturnType<typeof layerOf<"badcase">> }) {
  if (layer === null) {
    return <LayerShell title="badcase" note="本次没有 badcase 数据。" />;
  }
  const hallucination = Object.entries(layer.judge_hallucination);
  const lowScores = Object.entries(layer.manual_low_scores);
  return (
    <LayerShell title="badcase" subtitle="幻觉与低分条目">
      {layer.targeted !== undefined && layer.targeted.precision !== null && (
        <p className="text-t-sm text-text-3">
          <span className="mr-2 rounded-full bg-info-bg px-2 py-0.5 text-t-xs font-medium text-info-ink">
            参考
          </span>
          定向筛查查准率：{readoutText(layer.targeted.precision as Readout)}（题单{" "}
          {layer.targeted.items.length} 条）
        </p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-t-sm font-medium text-text-2">
          judge 幻觉条目（{hallucination.length}）
        </p>
        {hallucination.length === 0 && (
          <p className="text-t-sm text-n-500">本次 judge 未判出幻觉。</p>
        )}
        {hallucination.slice(0, 8).map(([item, flags]) => (
          <p key={item} className="truncate text-t-sm text-text-3" title={item}>
            {item}：{flags.join("、")}
          </p>
        ))}
        {hallucination.length > 8 && (
          <p className="text-t-sm text-n-500">…共 {hallucination.length} 条素材</p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-t-sm font-medium text-text-2">
          人工低分条目（{lowScores.length}）
        </p>
        {lowScores.length === 0 && (
          <p className="text-t-sm text-n-500">本次没有人工低分记录。</p>
        )}
        {lowScores.slice(0, 8).map(([key, reason]) => (
          <p key={key} className="truncate text-t-sm text-text-3" title={reason}>
            {key}
            {reason !== "" ? `：${reason}` : ""}
          </p>
        ))}
        {lowScores.length > 8 && (
          <p className="text-t-sm text-n-500">…共 {lowScores.length} 条</p>
        )}
      </div>
      <p className="text-t-xs text-n-500">
        打回重标走打标页重试列表（评测侧只挑条目）。
      </p>
    </LayerShell>
  );
}

function ReproLayer({
  layer,
  batch,
}: {
  layer: ReturnType<typeof layerOf<"reproducibility">>;
  batch: EvalBatchView;
}) {
  if (layer === null) {
    return (
      <LayerShell
        title="可复现信息"
        subtitle="来源与许可 · 调用与判定计数"
        note="本次没有可复现数据。"
      />
    );
  }
  const pills: string[] = [];
  if (layer.dataset_source !== null) {
    pills.push(
      `评测集 ${layer.dataset_source}${layer.dataset_license !== null ? ` · ${layer.dataset_license}` : ""}`,
    );
  }
  if (batch.config.benchmark !== null && batch.config.benchmark !== undefined) {
    pills.push(`参照批次 s${batch.config.benchmark}`);
  }
  pills.push(`裁判 ×${batch.config.judges.length}（快照随报告）`);
  pills.push(`维度 ×${batch.config.dimensions.length}`);
  pills.push(
    `判定 ${layer.pairs} 对（双序 ${layer.dual_pairs}）· 调用 ${layer.calls ?? "—"}/计划 ${layer.planned_calls ?? "—"}`,
  );
  if (layer.dsf_version !== null) {
    pills.push(`工具 ${layer.dsf_version}`);
  }
  return (
    <LayerShell title="可复现信息" subtitle="来源与许可 · 调用与判定计数">
      <div className="flex flex-wrap gap-2">
        {pills.map((pill) => (
          <span
            key={pill}
            className="rounded-full border border-border bg-card px-3 py-1 text-t-sm text-text-2"
          >
            {pill}
          </span>
        ))}
      </div>
      <p className="text-t-xs text-n-500">
        判定按「对」计、调用按实际发起计（双序加调用不加判定）；重跑出新报告、历史报告可回看。
      </p>
    </LayerShell>
  );
}
