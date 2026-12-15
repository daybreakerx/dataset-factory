/**
 * 沉浸式逐条质检工作台：左侧 300px 缩略图素材流（搜索 + 状态筛选 + 选中高亮），
 * 右侧独立滚动主舞台（高清媒体预览 + Lightbox 大图 + 维度大颗粒点选打分 / 双栏两两对比 + 键盘切条）。
 */

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FilmIcon,
  ImageIcon,
  Maximize2Icon,
  SearchIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
} from "lucide-react";
import type { ReactElement } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  EvalConfigPayload,
  EvalItemSummaryView,
  ManualScoreRequest,
} from "../../api";
import type { MediaPreviewTarget } from "../../components/media-lightbox";
import { MediaThumb } from "../../components/media-thumb";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { cn } from "../../lib/utils";
import {
  assetUrl,
  type BatchSummary,
  computeItemOverallAvg,
  formatScore,
  generateCandidatePairs,
  isItemHumanReviewed,
  normalizeMediaKind,
} from "./eval-helpers";

type ListFilter = "all" | "unreviewed" | "reviewed";
type InspectSubMode = "dimension" | "pairwise";

export interface EvalInspectViewProps {
  wid: string;
  config: EvalConfigPayload;
  batches: readonly BatchSummary[];
  items: readonly EvalItemSummaryView[];
  selectedItemKey: string | null;
  onSelectItemKey: (key: string | null) => void;
  saving: boolean;
  shortcutsDisabled: boolean;
  onSubmitScore: (payload: ManualScoreRequest) => Promise<boolean>;
  onOpenLightbox: (target: MediaPreviewTarget) => void;
  onOpenConfig: () => void;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
    ) !== null
  );
}

export function EvalInspectView({
  wid,
  config,
  batches,
  items,
  selectedItemKey,
  onSelectItemKey,
  saving,
  shortcutsDisabled,
  onSubmitScore,
  onOpenLightbox,
  onOpenConfig,
}: EvalInspectViewProps): ReactElement {
  const candidates = config.candidates ?? [];
  const dimensions = config.dimensions ?? [];
  const mode = config.mode ?? "dimension";

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ListFilter>("all");
  const [subMode, setSubMode] = useState<InspectSubMode>(
    mode === "pairwise" ? "pairwise" : "dimension",
  );

  // 模式变更时同步默认子面板
  useEffect(() => {
    if (mode === "pairwise") {
      setSubMode("pairwise");
    } else if (mode === "dimension") {
      setSubMode("dimension");
    }
  }, [mode]);

  const batchNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const b of batches) {
      map.set(b.seq, b.name);
    }
    return map;
  }, [batches]);

  const counts = useMemo(() => {
    let reviewed = 0;
    for (const row of items) {
      if (isItemHumanReviewed(row)) reviewed += 1;
    }
    return {
      all: items.length,
      reviewed,
      unreviewed: items.length - reviewed,
    };
  }, [items]);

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

  const currentIndex = useMemo(() => {
    if (filteredItems.length === 0) return -1;
    if (selectedItemKey) {
      const found = filteredItems.findIndex((row) => row.item === selectedItemKey);
      if (found >= 0) return found;
    }
    return 0;
  }, [filteredItems, selectedItemKey]);

  const currentItem = currentIndex >= 0 ? (filteredItems[currentIndex] ?? null) : null;

  // 当前选中行自动滚入可视区
  const activeRowRef = useRef<HTMLButtonElement | null>(null);
  const activeItemKey = currentItem?.item ?? null;
  useEffect(() => {
    if (!activeItemKey) return;
    const el = activeRowRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeItemKey]);

  const goPrev = useCallback(() => {
    if (currentIndex <= 0) return;
    const prev = filteredItems[currentIndex - 1];
    if (prev) onSelectItemKey(prev.item);
  }, [currentIndex, filteredItems, onSelectItemKey]);

  const goNext = useCallback(() => {
    if (currentIndex < 0 || currentIndex >= filteredItems.length - 1) return;
    const next = filteredItems[currentIndex + 1];
    if (next) onSelectItemKey(next.item);
  }, [currentIndex, filteredItems, onSelectItemKey]);

  // 键盘 ArrowLeft / ArrowRight 快捷切条
  useEffect(() => {
    if (shortcutsDisabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isInteractiveTarget(event.target)) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [shortcutsDisabled, goPrev, goNext]);

  // 维度打分状态
  const [dimBatchSeq, setDimBatchSeq] = useState<number>(candidates[0] ?? 1);
  const [dimScores, setDimScores] = useState<Record<string, boolean | number>>({});
  const [dimReason, setDimReason] = useState("");

  // 两两对比状态
  const pairs = useMemo(() => generateCandidatePairs(candidates), [candidates]);
  const [pairIndex, setPairIndex] = useState(0);
  const activePair = pairs[pairIndex] ?? pairs[0] ?? null;
  const pairA = activePair?.[0] ?? candidates[0] ?? 1;
  const pairB = activePair?.[1] ?? candidates[1] ?? candidates[0] ?? 1;
  const [pairWinner, setPairWinner] = useState<"a" | "b" | "tie">("tie");
  const [pairReason, setPairReason] = useState("");

  useEffect(() => {
    if (candidates.length > 0 && !candidates.includes(dimBatchSeq)) {
      setDimBatchSeq(candidates[0] ?? 1);
    }
  }, [candidates, dimBatchSeq]);

  useEffect(() => {
    if (pairIndex >= pairs.length) {
      setPairIndex(0);
    }
  }, [pairIndex, pairs.length]);

  useEffect(() => {
    if (!currentItem) return;
    const existing = currentItem.human_dimensions[String(dimBatchSeq)];
    const initial: Record<string, boolean | number> = {};
    for (const dim of dimensions) {
      const val = existing?.scores[dim.name];
      if (val !== undefined) {
        initial[dim.name] = val;
      } else {
        initial[dim.name] = dim.kind === "score5" ? 3 : true;
      }
    }
    setDimScores(initial);
    setDimReason(existing?.reason ?? "");
  }, [currentItem, dimBatchSeq, dimensions]);

  useEffect(() => {
    if (!currentItem || !activePair) return;
    const [lo, hi] = activePair;
    const existing = currentItem.human_pairwise.find(
      (r) => r.pair_a === lo && r.pair_b === hi,
    );
    if (!existing) {
      setPairWinner("tie");
      setPairReason("");
      return;
    }
    setPairWinner(existing.winner);
    setPairReason(existing.reason);
  }, [currentItem, activePair]);

  const nextItemKey = useMemo(() => {
    if (currentIndex < 0) return null;
    return (
      filteredItems[currentIndex + 1]?.item ??
      (filter === "unreviewed" ? (filteredItems[currentIndex - 1]?.item ?? null) : null)
    );
  }, [currentIndex, filteredItems, filter]);

  const handleSaveDimension = async (advance: boolean) => {
    if (!currentItem) return;
    const targetNext = advance ? nextItemKey : null;
    const ok = await onSubmitScore({
      kind: "dimension",
      item: currentItem.item,
      batch_seq: dimBatchSeq,
      scores: dimScores,
      reason: dimReason,
    });
    if (ok && targetNext) {
      onSelectItemKey(targetNext);
    }
  };

  const handleSavePairwise = async (advance: boolean) => {
    if (!currentItem || !activePair) return;
    const targetNext = advance ? nextItemKey : null;
    const ok = await onSubmitScore({
      kind: "pairwise",
      item: currentItem.item,
      pair_a: pairA,
      pair_b: pairB,
      winner: pairWinner,
      reason: pairReason,
    });
    if (ok && targetNext) {
      onSelectItemKey(targetNext);
    }
  };

  if (candidates.length === 0) {
    return (
      <div className="mx-auto my-10 max-w-lg rounded-xl border border-border bg-card p-8 text-center">
        <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-muted text-text-2">
          <SparklesIcon className="size-5" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-t-lg font-medium text-text-1">尚未配置候选批次</h3>
        <p className="mt-2 text-t-sm text-text-3">
          请先在评测配置中选择至少一个候选批次，再进行逐条素材质检与人工打分。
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

  if (items.length === 0) {
    return (
      <div className="m-6 rounded-xl border border-border bg-card p-8 text-center text-t-sm text-text-3">
        当前工作目录暂无可质检素材，请先在打标页导入素材。
      </div>
    );
  }

  const canShowDim = (mode === "dimension" || mode === "both") && dimensions.length > 0;
  const canShowPair = (mode === "pairwise" || mode === "both") && pairs.length > 0;
  const effectiveSubMode: InspectSubMode =
    canShowDim && canShowPair ? subMode : canShowPair ? "pairwise" : "dimension";

  const mediaUrl = currentItem ? assetUrl(wid, currentItem.item) : "";
  const mediaKind = currentItem ? normalizeMediaKind(currentItem.media) : "image";
  const aiDimForBatch = currentItem?.ai_dimensions[String(dimBatchSeq)];
  const aiPairForActive = currentItem?.ai_pairwise.find(
    (r) => r.pair_a === pairA && r.pair_b === pairB,
  );

  const labelForBatch = (seq: number) => {
    const name = batchNameMap.get(seq);
    return name ? `s${seq} · ${name}` : `s${seq}`;
  };

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0 lg:flex-row">
      {/* 左栏：素材流（桌面 300px 独立滚动） */}
      <aside className="flex w-full shrink-0 flex-col border-b border-border bg-card lg:h-full lg:min-h-0 lg:w-[300px] lg:border-r lg:border-b-0">
        <div className="space-y-2.5 border-b border-border p-3">
          <div className="relative">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-4"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="搜索质检素材"
              placeholder="搜索文件名…"
              className="h-(--h-sm) pl-8 text-t-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <fieldset className="flex items-center gap-1" aria-label="素材流筛选">
            {(
              [
                ["all", `全部 ${counts.all}`],
                ["unreviewed", `未质检 ${counts.unreviewed}`],
                ["reviewed", `已质检 ${counts.reviewed}`],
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
                    "flex-1 rounded-full border py-1 text-center text-t-xs font-medium transition-colors",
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

        <div className="max-h-72 overflow-y-auto p-2 lg:max-h-none lg:min-h-0 lg:flex-1">
          {filteredItems.length === 0 ? (
            <div className="px-3 py-8 text-center text-t-xs text-text-4">
              当前筛选条件下无素材
            </div>
          ) : (
            <div className="space-y-1">
              {filteredItems.map((row) => {
                const active = row.item === currentItem?.item;
                const reviewed = isItemHumanReviewed(row);
                const rowMedia = normalizeMediaKind(row.media);
                const thumbSrc = assetUrl(wid, row.item);
                const aiAvg = computeItemOverallAvg(row, candidates, dimensions, "ai");
                const subText = reviewed
                  ? aiAvg !== null
                    ? `AI ${aiAvg.toFixed(1)} · 已人工质检`
                    : "已人工质检"
                  : aiAvg !== null
                    ? `AI ${aiAvg.toFixed(1)} · 人工未评`
                    : "人工未评";

                return (
                  <button
                    key={row.item}
                    ref={active ? activeRowRef : null}
                    type="button"
                    onClick={() => onSelectItemKey(row.item)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg border px-2 py-2 text-left transition-colors",
                      active
                        ? "border-primary/40 bg-accent text-text-1"
                        : "border-transparent text-text-2 hover:bg-accent/60",
                    )}
                  >
                    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-n-100 dark:bg-n-0">
                      <MediaThumb
                        key={thumbSrc}
                        src={thumbSrc}
                        kind={rowMedia}
                        fallback={
                          rowMedia === "video" ? (
                            <FilmIcon
                              className="size-4 text-text-4"
                              aria-hidden="true"
                            />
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
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-t-sm font-medium text-text-1">
                          {row.name}
                        </span>
                        {reviewed ? (
                          <span
                            className="size-1.5 shrink-0 rounded-full bg-ok-dot"
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-t-xs text-text-4">{subText}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* 右主舞台：独立滚动，上下分屏 */}
      <section className="min-w-0 flex-1 bg-background lg:min-h-0 lg:overflow-y-auto">
        {!currentItem ? (
          <div className="flex h-full items-center justify-center p-8 text-t-sm text-text-4">
            请选择左侧素材开始质检。
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4 p-5">
            {/* 顶条：文件名 + 媒体类型 + 计数 + 上一条/下一条 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="truncate text-t-md font-medium text-text-1">
                  {currentItem.name}
                </h3>
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-t-xs text-text-3">
                  {mediaKind === "video" ? "视频" : "图片"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-t-xs tabular-nums text-text-4">
                  {currentIndex + 1} / {filteredItems.length}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentIndex <= 0}
                  onClick={goPrev}
                >
                  <ChevronLeftIcon aria-hidden="true" />
                  上一条
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentIndex >= filteredItems.length - 1}
                  onClick={goNext}
                >
                  下一条
                  <ChevronRightIcon aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* 媒体预览舞台 */}
            <div className="relative flex h-72 w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-n-100 sm:h-80 dark:bg-n-0">
              {mediaKind === "video" ? (
                // biome-ignore lint/a11y/useMediaCaption: 本地原件播放无外挂字幕轨道
                <video
                  key={mediaUrl}
                  src={mediaUrl}
                  controls
                  aria-label={currentItem.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <button
                  type="button"
                  aria-label={`查看大图 ${currentItem.name}`}
                  onClick={() =>
                    onOpenLightbox({
                      url: mediaUrl,
                      kind: "image",
                      name: currentItem.name,
                    })
                  }
                  className="group relative flex size-full cursor-zoom-in items-center justify-center border-0 bg-transparent p-2"
                >
                  <img
                    key={mediaUrl}
                    src={mediaUrl}
                    alt={currentItem.name}
                    className="max-h-full max-w-full rounded object-contain"
                  />
                  <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-md border border-border bg-card/90 px-2 py-1 text-t-xs text-text-2 opacity-0 shadow-xs transition-opacity group-hover:opacity-100">
                    <Maximize2Icon className="size-3" aria-hidden="true" />
                    查看原图
                  </span>
                </button>
              )}
            </div>

            {/* 质检与打分区 */}
            <div className="rounded-xl border border-border bg-card p-5">
              {/* mode === "both" 时的子切换 */}
              {canShowDim && canShowPair ? (
                <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
                  <div
                    role="tablist"
                    aria-label="质检打分模式切换"
                    className="inline-flex items-center rounded-md border border-border bg-muted p-0.5"
                  >
                    {(
                      [
                        ["dimension", "维度打分"],
                        ["pairwise", "两两对比"],
                      ] as const
                    ).map(([key, label]) => {
                      const active = effectiveSubMode === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSubMode(key)}
                          className={cn(
                            "h-7 rounded px-3 text-t-xs font-medium transition-colors",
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
                  <span className="text-t-xs text-text-4">快捷键：← / → 切换素材</span>
                </div>
              ) : null}

              {/* 维度打分面板 */}
              {effectiveSubMode === "dimension" && canShowDim ? (
                <div className="space-y-4">
                  {/* 候选批次切换胶囊 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {candidates.map((seq) => {
                      const active = seq === dimBatchSeq;
                      const scored =
                        currentItem.human_dimensions[String(seq)] !== undefined;
                      return (
                        <button
                          key={seq}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDimBatchSeq(seq)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-t-xs font-medium transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent",
                          )}
                        >
                          <span>{labelForBatch(seq)}</span>
                          {scored ? (
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                active ? "bg-ok-bd" : "bg-ok-dot",
                              )}
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  {/* 完整 Caption 卡片 */}
                  <div className="rounded-lg border border-border bg-n-25 p-3.5">
                    <div className="text-t-xs font-medium text-text-4">
                      {labelForBatch(dimBatchSeq)} 产物文本
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-t-sm leading-relaxed text-text-1">
                      {currentItem.captions[String(dimBatchSeq)] ??
                        "（该批次暂无产物）"}
                    </p>
                  </div>

                  {/* AI 裁判参考条 */}
                  {aiDimForBatch ? (
                    <div className="rounded-lg border border-info-bd bg-info-bg px-3.5 py-2.5 text-t-xs text-info-ink">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">AI 裁判参考</span>
                        {dimensions.map((dim) => {
                          const v = aiDimForBatch.scores[dim.name];
                          if (v === undefined) return null;
                          const txt =
                            typeof v === "boolean" ? (v ? "是" : "否") : formatScore(v);
                          return (
                            <span
                              key={dim.name}
                              className="rounded border border-info-bd bg-card/70 px-2 py-0.5 tabular-nums text-text-1"
                            >
                              {dim.name}: {txt}
                            </span>
                          );
                        })}
                      </div>
                      {aiDimForBatch.reason ? (
                        <p className="mt-1.5 text-text-2">{aiDimForBatch.reason}</p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 人工维度打分表单 */}
                  <div className="space-y-3 pt-1">
                    {dimensions.map((dim) => (
                      <div
                        key={dim.name}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-n-25 px-3.5 py-2.5"
                      >
                        <div>
                          <span className="text-t-sm font-medium text-text-1">
                            {dim.name}
                          </span>
                          <span className="ml-2 text-t-xs text-text-4">
                            {dim.kind === "score5" ? "1–5 分" : "是/否"}
                          </span>
                        </div>

                        {dim.kind === "score5" ? (
                          <fieldset
                            className="flex items-center gap-1.5"
                            aria-label={`${dim.name}评分`}
                          >
                            {[1, 2, 3, 4, 5].map((n) => {
                              const selected = dimScores[dim.name] === n;
                              return (
                                <Button
                                  key={n}
                                  type="button"
                                  size="default"
                                  variant={selected ? "default" : "outline"}
                                  aria-label={`${dim.name} ${n} 分`}
                                  aria-pressed={selected}
                                  className="min-w-9 px-0 tabular-nums"
                                  onClick={() =>
                                    setDimScores((prev) => ({ ...prev, [dim.name]: n }))
                                  }
                                >
                                  {n}
                                </Button>
                              );
                            })}
                          </fieldset>
                        ) : (
                          <fieldset
                            className="inline-flex items-center gap-1.5"
                            aria-label={`${dim.name}判断`}
                          >
                            {(
                              [
                                [true, "是"],
                                [false, "否"],
                              ] as const
                            ).map(([val, label]) => {
                              const selected = dimScores[dim.name] === val;
                              return (
                                <Button
                                  key={label}
                                  type="button"
                                  size="default"
                                  variant={selected ? "default" : "outline"}
                                  aria-label={`${dim.name} ${label}`}
                                  aria-pressed={selected}
                                  className="min-w-14"
                                  onClick={() =>
                                    setDimScores((prev) => ({
                                      ...prev,
                                      [dim.name]: val,
                                    }))
                                  }
                                >
                                  {label}
                                </Button>
                              );
                            })}
                          </fieldset>
                        )}
                      </div>
                    ))}

                    <Textarea
                      rows={2}
                      aria-label="维度打分备注"
                      placeholder="补充人工质检备注（选填）"
                      value={dimReason}
                      onChange={(e) => setDimReason(e.target.value)}
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        onClick={() => void handleSaveDimension(false)}
                      >
                        保存
                      </Button>
                      <Button
                        type="button"
                        disabled={saving || nextItemKey === null}
                        onClick={() => void handleSaveDimension(true)}
                      >
                        保存并下一条
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* 两两对比面板 */}
              {effectiveSubMode === "pairwise" && canShowPair ? (
                <div className="space-y-4">
                  {/* 超过 2 个候选时提供对比对快速切换 */}
                  {pairs.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pairs.map(([a, b], idx) => {
                        const active = idx === pairIndex;
                        const judged = currentItem.human_pairwise.some(
                          (r) => r.pair_a === a && r.pair_b === b,
                        );
                        return (
                          <button
                            key={`${a}-${b}`}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setPairIndex(idx)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-t-xs font-medium transition-colors",
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent",
                            )}
                          >
                            <span>
                              s{a} vs s{b}
                            </span>
                            {judged ? (
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  active ? "bg-ok-bd" : "bg-ok-dot",
                                )}
                                aria-hidden="true"
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* AI 裁判对比参考 */}
                  {aiPairForActive ? (
                    <div className="rounded-lg border border-info-bd bg-info-bg px-3.5 py-2.5 text-t-xs text-info-ink">
                      <span className="font-medium">
                        AI 裁判推荐：
                        {aiPairForActive.winner === "a"
                          ? `A 更好 (s${pairA})`
                          : aiPairForActive.winner === "b"
                            ? `B 更好 (s${pairB})`
                            : "平局"}
                      </span>
                      {aiPairForActive.reason ? (
                        <p className="mt-1 text-text-2">{aiPairForActive.reason}</p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 左右双栏并排 Caption */}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-border bg-n-25 p-3.5">
                      <div className="flex items-center gap-2 text-t-xs font-medium text-text-3">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-text-1">
                          A
                        </span>
                        <span>{labelForBatch(pairA)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-t-sm leading-relaxed text-text-1">
                        {currentItem.captions[String(pairA)] ?? "（该批次暂无产物）"}
                      </p>
                    </div>

                    <div className="rounded-lg border border-border bg-n-25 p-3.5">
                      <div className="flex items-center gap-2 text-t-xs font-medium text-text-3">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-text-1">
                          B
                        </span>
                        <span>{labelForBatch(pairB)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-t-sm leading-relaxed text-text-1">
                        {currentItem.captions[String(pairB)] ?? "（该批次暂无产物）"}
                      </p>
                    </div>
                  </div>

                  {/* 三选一判定按钮组 */}
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ["a", "A 更好"],
                        ["tie", "平局"],
                        ["b", "B 更好"],
                      ] as const
                    ).map(([val, label]) => {
                      const selected = pairWinner === val;
                      return (
                        <Button
                          key={val}
                          type="button"
                          size="lg"
                          variant={selected ? "default" : "outline"}
                          aria-pressed={selected}
                          onClick={() => setPairWinner(val)}
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>

                  <Input
                    type="text"
                    aria-label="对比打分理由"
                    placeholder="对比理由（选填）"
                    value={pairReason}
                    onChange={(e) => setPairReason(e.target.value)}
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={saving}
                      onClick={() => void handleSavePairwise(false)}
                    >
                      保存
                    </Button>
                    <Button
                      type="button"
                      disabled={saving || nextItemKey === null}
                      onClick={() => void handleSavePairwise(true)}
                    >
                      保存并下一条
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
