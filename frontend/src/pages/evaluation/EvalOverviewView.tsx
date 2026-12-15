/**
 * 汇总概览视图：未配置引导空态、4 枚紧凑 KPI 指标卡、候选批次排行与维度横向对比条、
 * 可搜索筛选且点击可跳转至逐条质检的素材明细速览，以及带二次确认的清空结果入口。
 */

import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FilmIcon,
  ImageIcon,
  RefreshCwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
} from "lucide-react";
import type { ReactElement } from "react";
import { useMemo, useState } from "react";
import type {
  EvalConfigPayload,
  EvalItemSummaryView,
  EvalRunStatusView,
  EvalSummaryView,
} from "../../api";
import { TrashIcon } from "../../components/icons";
import { MediaThumb } from "../../components/media-thumb";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { Input } from "../../components/ui/input";
import { cn } from "../../lib/utils";
import {
  assetUrl,
  type ClearSource,
  computeItemBatchAvg,
  formatRate,
  formatScore,
  getLeadingCandidateSeqs,
  isItemHumanReviewed,
  normalizeMediaKind,
} from "./eval-helpers";

type ItemFilter = "all" | "reviewed" | "unreviewed";
type DimSource = "ai" | "human";

export interface EvalOverviewViewProps {
  wid: string;
  config: EvalConfigPayload;
  run: EvalRunStatusView;
  summary: EvalSummaryView | null;
  busy: boolean;
  onOpenConfig: () => void;
  onSelectItem: (itemKey: string) => void;
  onRequestClear: (source: ClearSource) => void;
  onRefresh: () => void;
}

function summarizePairwiseTag(list: EvalItemSummaryView["ai_pairwise"]): string | null {
  if (list.length === 0) return null;
  const first = list[0];
  if (!first) return null;
  const label =
    first.winner === "tie"
      ? `s${first.pair_a}=s${first.pair_b}`
      : first.winner === "a"
        ? `s${first.pair_a} 胜`
        : `s${first.pair_b} 胜`;
  return list.length > 1 ? `${label} +${list.length - 1}` : label;
}

export function EvalOverviewView({
  wid,
  config,
  run,
  summary,
  busy,
  onOpenConfig,
  onSelectItem,
  onRequestClear,
  onRefresh,
}: EvalOverviewViewProps): ReactElement {
  const [dimSource, setDimSource] = useState<DimSource>("ai");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ItemFilter>("all");

  const candidates = summary?.candidate_summaries ?? [];
  const items = summary?.items ?? [];
  const dimensions = config.dimensions ?? [];
  const isRunning = run.status === "running";

  const leadingSeqs = useMemo(() => getLeadingCandidateSeqs(candidates), [candidates]);

  const humanReviewedCount = useMemo(
    () => items.filter((row) => isItemHumanReviewed(row)).length,
    [items],
  );

  const aiCoveredCount = useMemo(
    () =>
      items.filter(
        (row) =>
          Object.keys(row.ai_dimensions).length > 0 || row.ai_pairwise.length > 0,
      ).length,
    [items],
  );

  const aiProgress = useMemo(() => {
    if (isRunning && run.total > 0) {
      return {
        done: run.done,
        total: run.total,
        pct: Math.min(100, Math.round((run.done / run.total) * 100)),
      };
    }
    if (items.length === 0) {
      return { done: 0, total: 0, pct: 0 };
    }
    return {
      done: aiCoveredCount,
      total: items.length,
      pct: Math.min(100, Math.round((aiCoveredCount / items.length) * 100)),
    };
  }, [isRunning, run.done, run.total, items.length, aiCoveredCount]);

  const humanPct =
    items.length > 0
      ? Math.min(100, Math.round((humanReviewedCount / items.length) * 100))
      : 0;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((row) => {
      if (filter === "reviewed" && !isItemHumanReviewed(row)) return false;
      if (filter === "unreviewed" && isItemHumanReviewed(row)) return false;
      if (
        q &&
        !row.name.toLowerCase().includes(q) &&
        !row.item.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, filter]);

  // 未配置候选批次时的居中引导空态
  if (config.candidates.length === 0) {
    return (
      <div className="mx-auto my-10 max-w-lg rounded-xl border border-border bg-card p-8 text-center">
        <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-muted text-text-2">
          <SparklesIcon className="size-5" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-t-lg font-medium text-text-1">
          配置评测方案以开始质检与对比
        </h3>
        <p className="mt-2 text-t-sm text-text-3">
          选择要参与对比的打标批次与评测维度，即可启动 AI
          裁判自动打分，或直接进入逐条质检工作台进行人工审阅与两两对比。
        </p>
        <div className="mt-6 flex justify-center">
          <Button type="button" onClick={onOpenConfig}>
            <SlidersHorizontalIcon aria-hidden="true" />
            配置评测方案
          </Button>
        </div>
      </div>
    );
  }

  const showDimBars =
    config.mode !== "pairwise" && dimensions.length > 0 && candidates.length > 0;
  const showPairwiseCols = config.mode !== "dimension";
  const showDimCols = config.mode !== "pairwise";

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* 运行失败或部分失败提示条 */}
      {run.error || run.failed > 0 ? (
        <div
          role="alert"
          className={cn(
            "flex items-start gap-2.5 rounded-lg border px-4 py-3 text-t-sm",
            run.status === "failed"
              ? "border-bad-bd bg-bad-bg text-bad-ink"
              : "border-warn-bd bg-warn-bg text-warn-ink",
          )}
        >
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {run.failed > 0 ? (
              <span className="font-medium">本次运行有 {run.failed} 项任务失败。</span>
            ) : null}
            {run.error ? <span className="ml-1 break-all">{run.error}</span> : null}
          </div>
        </div>
      ) : null}

      {/* 1. 顶部 4 枚紧凑 KPI 指标卡 */}
      <section
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="评测关键指标"
      >
        <div className="rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="text-t-xs text-text-4">候选批次数</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold tabular-nums text-text-1">
              {config.candidates.length}
            </span>
            <span className="text-t-xs text-text-4">个批次</span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="text-t-xs text-text-4">素材总数</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold tabular-nums text-text-1">
              {items.length}
            </span>
            <span className="text-t-xs text-text-4">条素材</span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="flex items-center justify-between text-t-xs text-text-4">
            <span>AI 评测进度</span>
            <span className="tabular-nums text-text-2">
              {aiProgress.done}/{aiProgress.total}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums text-text-1">
              {aiProgress.pct}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${aiProgress.pct}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="flex items-center justify-between text-t-xs text-text-4">
            <span>人工质检覆盖度</span>
            <span className="tabular-nums text-text-2">
              {humanReviewedCount}/{items.length}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums text-text-1">
              {humanPct}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-ok-ink transition-[width] duration-300"
              style={{ width: `${humanPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* 2. 候选批次对比与排行区 */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-t-md font-medium text-text-1">候选批次对比与排行</h3>
            <p className="mt-0.5 text-t-xs text-text-4">
              实时聚合无快照；AI 与人工指标严格分离，综合均分仅统计 1–5 分制维度。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onRefresh}
            >
              <RefreshCwIcon aria-hidden="true" />
              刷新
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || isRunning}
                >
                  <TrashIcon aria-hidden="true" />
                  清空结果
                  <ChevronDownIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onRequestClear("ai")}>
                  清空 AI
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onRequestClear("human")}>
                  清空人工
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-bad-ink focus:text-bad-ink"
                  onSelect={() => onRequestClear("all")}
                >
                  清空全部
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="overflow-x-auto px-5 py-3">
          <table className="w-full border-collapse text-left text-t-sm">
            <thead>
              <tr className="border-b border-border text-t-xs text-text-4">
                <th className="py-2 pr-4 font-medium">候选批次</th>
                {showDimCols ? (
                  <th className="py-2 pr-4 font-medium">AI 综合均分</th>
                ) : null}
                {showPairwiseCols ? (
                  <th className="py-2 pr-4 font-medium">AI 胜率 (胜/负/平)</th>
                ) : null}
                {showDimCols ? (
                  <th className="py-2 pr-4 font-medium">人工综合均分</th>
                ) : null}
                {showPairwiseCols ? (
                  <th className="py-2 font-medium">人工胜率 (胜/负/平)</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {candidates.map((row) => {
                const isLeader = leadingSeqs.has(row.batch_seq);
                return (
                  <tr
                    key={row.batch_seq}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-t-xs font-medium text-text-2">
                          s{row.batch_seq}
                        </span>
                        <span className="font-medium text-text-1">
                          {row.batch_name}
                        </span>
                        {isLeader ? (
                          <span className="inline-flex items-center rounded-full border border-ok-bd bg-ok-bg px-2 py-0.5 text-t-xs font-medium text-ok-ink">
                            领先
                          </span>
                        ) : null}
                      </div>
                    </td>
                    {showDimCols ? (
                      <td className="py-3 pr-4 font-medium tabular-nums text-text-1">
                        {formatScore(row.ai_overall_avg)}
                      </td>
                    ) : null}
                    {showPairwiseCols ? (
                      <td className="py-3 pr-4 tabular-nums text-text-2">
                        {formatRate(row.ai_win_rate)}{" "}
                        <span className="text-t-xs text-text-4">
                          ({row.ai_wins}/{row.ai_losses}/{row.ai_ties})
                        </span>
                      </td>
                    ) : null}
                    {showDimCols ? (
                      <td className="py-3 pr-4 font-medium tabular-nums text-text-1">
                        {formatScore(row.human_overall_avg)}
                      </td>
                    ) : null}
                    {showPairwiseCols ? (
                      <td className="py-3 tabular-nums text-text-2">
                        {formatRate(row.human_win_rate)}{" "}
                        <span className="text-t-xs text-text-4">
                          ({row.human_wins}/{row.human_losses}/{row.human_ties})
                        </span>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 各维度得分横向对比条 */}
        {showDimBars ? (
          <div className="border-t border-border px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-t-sm font-medium text-text-1">各维度得分横向对比</h4>
              <div
                role="tablist"
                aria-label="维度对比来源切换"
                className="inline-flex items-center rounded-md border border-border bg-muted p-0.5"
              >
                {(
                  [
                    ["ai", "AI 评分"],
                    ["human", "人工评分"],
                  ] as const
                ).map(([key, label]) => {
                  const active = dimSource === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setDimSource(key)}
                      className={cn(
                        "h-6 rounded px-2.5 text-t-xs font-medium transition-colors",
                        active
                          ? "bg-card text-text-1 shadow-xs"
                          : "text-text-3 hover:text-text-1",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3.5 grid gap-4 md:grid-cols-2">
              {dimensions.map((dim) => (
                <div
                  key={dim.name}
                  className="rounded-lg border border-border bg-n-25 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-t-sm font-medium text-text-1">
                      {dim.name}
                    </span>
                    <span className="text-t-xs text-text-4">
                      {dim.kind === "score5" ? "1–5 分制" : "是非通过率"}
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {candidates.map((row) => {
                      const map =
                        dimSource === "ai"
                          ? row.ai_dimension_avgs
                          : row.human_dimension_avgs;
                      const raw = map[dim.name];
                      const hasVal = typeof raw === "number";
                      const pct = hasVal
                        ? dim.kind === "score5"
                          ? Math.min(100, Math.max(0, (raw / 5) * 100))
                          : Math.min(100, Math.max(0, raw * 100))
                        : 0;
                      const display = hasVal
                        ? dim.kind === "score5"
                          ? `${raw.toFixed(2)} / 5`
                          : `${Math.round(raw * 100)}%`
                        : "—";

                      return (
                        <div key={row.batch_seq} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-t-xs">
                            <span className="truncate text-text-2">
                              s{row.batch_seq} · {row.batch_name}
                            </span>
                            <span className="shrink-0 font-medium tabular-nums text-text-1">
                              {display}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full transition-[width] duration-300",
                                dimSource === "ai" ? "bg-primary" : "bg-ok-ink",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* 3. 素材明细速览区 */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-t-md font-medium text-text-1">
              素材明细速览
              <span className="ml-2 text-t-xs font-normal text-text-4">
                ({filteredItems.length} / {items.length})
              </span>
            </h3>
            <p className="mt-0.5 text-t-xs text-text-4">
              点击任意行可直接切换至「逐条质检」视图并定位到该素材。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <SearchIcon
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-4"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="搜索素材文件名"
                placeholder="搜索文件名…"
                className="h-(--h-sm) pl-8 text-t-sm"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <fieldset
              className="inline-flex items-center gap-1"
              aria-label="素材状态筛选"
            >
              {(
                [
                  ["all", "全部"],
                  ["reviewed", "已人工质检"],
                  ["unreviewed", "未质检"],
                ] as const
              ).map(([key, label]) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(key)}
                    className={cn(
                      "h-(--h-sm) rounded-full border px-2.5 text-t-xs font-medium transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </fieldset>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="px-5 py-10 text-center text-t-sm text-text-4">
            {items.length === 0
              ? "当前工作目录尚无素材。"
              : "没有符合当前筛选条件的素材。"}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredItems.map((row) => {
              const reviewed = isItemHumanReviewed(row);
              const mediaKind = normalizeMediaKind(row.media);
              const thumbSrc = assetUrl(wid, row.item);
              const aiPairTag = summarizePairwiseTag(row.ai_pairwise);
              const humanPairTag = summarizePairwiseTag(row.human_pairwise);

              return (
                <button
                  key={row.item}
                  type="button"
                  onClick={() => onSelectItem(row.item)}
                  className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-n-150"
                >
                  <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-n-100 dark:bg-n-0">
                    <MediaThumb
                      key={thumbSrc}
                      src={thumbSrc}
                      kind={mediaKind}
                      fallback={
                        mediaKind === "video" ? (
                          <FilmIcon className="size-4 text-text-4" aria-hidden="true" />
                        ) : (
                          <ImageIcon
                            className="size-4 text-text-4"
                            aria-hidden="true"
                          />
                        )
                      }
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-t-sm font-medium text-text-1">
                        {row.name}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                          reviewed
                            ? "border-ok-bd bg-ok-bg text-ok-ink"
                            : "border-border bg-muted text-text-4",
                        )}
                      >
                        {reviewed ? "已人工质检" : "未质检"}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-t-xs text-text-3">
                      {showDimCols
                        ? config.candidates.map((seq) => {
                            const aiAvg = computeItemBatchAvg(
                              row.ai_dimensions[String(seq)]?.scores,
                              dimensions,
                            );
                            const huAvg = computeItemBatchAvg(
                              row.human_dimensions[String(seq)]?.scores,
                              dimensions,
                            );
                            return (
                              <span key={seq} className="tabular-nums">
                                <span className="font-mono text-text-4">s{seq}</span> AI{" "}
                                {formatScore(aiAvg)} / 人工 {formatScore(huAvg)}
                              </span>
                            );
                          })
                        : null}
                      {showPairwiseCols && (aiPairTag || humanPairTag) ? (
                        <span className="tabular-nums text-text-3">
                          对比：
                          {aiPairTag ? `AI ${aiPairTag}` : "AI —"}
                          {" · "}
                          {humanPairTag ? `人工 ${humanPairTag}` : "人工 —"}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <ChevronRightIcon
                    className="size-4 shrink-0 text-text-4"
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
