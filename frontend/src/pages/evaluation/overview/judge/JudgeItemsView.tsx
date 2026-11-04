/**
 * judge 条目浏览视图（12 页「骨架」稿）：左列按素材列出（搜索、行首媒体类型
 * 图标、行尾活动方块组——judge 位吃 SSE 会话内逐条完成集、人工位吃题单进度）、
 * 右画布＝画布头（位置/上一条/下一条）＋素材舞台（44vh，视频原生渲染）＋
 * caption 对照栏（基准列固定在左＋候选列，横向滚动）。
 *
 * 走查项（条目级 judge 读数／理由段、按完成分组的折叠列表）：条目级评分视图
 * （items）端点未设——judge 逐条读数与跨会话完成态无 API 来源，读数段与分组
 * 随端点走查定形（任务线在案）。
 */
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ExternalLinkIcon,
  FileIcon,
  FilmIcon,
  ImageIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../../../api";
import type { EvalBatchView, EvalSamplesView } from "../../../../api/eval";
import type { components } from "../../../../api-types.gen";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { cn } from "../../../../lib/utils";

type ItemRowView = components["schemas"]["ItemRowView"];
type BatchView = components["schemas"]["BatchView"];

interface Props {
  wid: string;
  batch: EvalBatchView;
  batches: BatchView[];
  samples: EvalSamplesView | null;
  items: ItemRowView[] | null;
  /** judge 逐条完成集（SSE 会话内；条目级端点未设，跨会话按「未开始」降级）。 */
  judgeDoneItems: { dim: Set<string>; pair: Set<string> };
}

/** 一条素材在一个批次里的 caption（null＝读取中/失败都按占位处理）。 */
interface CaptionSlot {
  batchSeq: number;
  label: string;
  benchmark: boolean;
  text: string | null;
  failed: boolean;
}

/** 活动方块四态（骨架稿 States：形状＋颜色双编码）。 */
type SquareState = "done" | "active" | "pending" | "off";

function ActivitySquare({ state, label }: { state: SquareState; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        "size-[7px] shrink-0 rounded-[2px] border",
        state === "done" && "border-ok-ink bg-ok-ink",
        state === "active" && "border-primary bg-primary",
        state === "pending" && "border-n-400 bg-transparent",
        // 不涉及＝浅底加斜线（形状＋颜色双编码，斜线用渐变画）。
        state === "off" &&
          "border-transparent bg-n-200 bg-[linear-gradient(45deg,transparent_42%,--color-n-400_42%,--color-n-400_58%,transparent_58%)]",
      )}
    />
  );
}

const MEDIA_ICON = {
  image: ImageIcon,
  video: FilmIcon,
  file: FileIcon,
} as const;

export function JudgeItemsView({
  wid,
  batch,
  batches,
  samples,
  items,
  judgeDoneItems,
}: Props) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [captions, setCaptions] = useState<CaptionSlot[]>([]);

  const pool = useMemo(() => {
    const rows: { seq: number; benchmark: boolean }[] = [];
    if (batch.config.benchmark !== null && batch.config.benchmark !== undefined) {
      rows.push({ seq: batch.config.benchmark, benchmark: true });
    }
    for (const seq of batch.config.candidates) rows.push({ seq, benchmark: false });
    return rows.map((row) => {
      const entry = batches.find((item) => item.seq === row.seq);
      return {
        seq: row.seq,
        benchmark: row.benchmark,
        label: entry === undefined ? `s${row.seq}` : `${entry.id} · ${entry.name}`,
      };
    });
  }, [batch, batches]);

  // 人工进度（题单有 API）；judge 完成态只在 SSE 会话内可知（走查项降级）。
  const progress = samples?.progress ?? {};
  const humanDone = (item: string, phase: "dimension" | "pair"): boolean => {
    const entry = progress[item];
    if (entry === undefined) return false;
    return Boolean(phase === "dimension" ? entry.dimension : entry.pair);
  };
  const humanQueued = (item: string): boolean =>
    samples !== null && progress[item] !== undefined;

  // 活动方块（填序固定 judge维度→judge对比→人工维度→人工对比；1–3 横排、4 2×2）。
  const squaresOf = (item: string) => {
    const list: { state: SquareState; label: string }[] = [];
    if (batch.config.dimension_scoring) {
      list.push({
        state: judgeDoneItems.dim.has(item) ? "done" : "pending",
        label: judgeDoneItems.dim.has(item) ? "judge 维度已完成" : "judge 维度未开始",
      });
    }
    if (batch.config.pairwise) {
      list.push({
        state: judgeDoneItems.pair.has(item) ? "done" : "pending",
        label: judgeDoneItems.pair.has(item) ? "judge 对比已完成" : "judge 对比未开始",
      });
    }
    if (batch.config.human.dimension_manual) {
      list.push({
        state: humanDone(item, "dimension")
          ? "done"
          : humanQueued(item)
            ? "pending"
            : "off",
        label: humanDone(item, "dimension")
          ? "人工维度已完成"
          : humanQueued(item)
            ? "人工维度未完成"
            : "人工维度不在本轮题单",
      });
    }
    if (batch.config.human.pairwise_manual) {
      list.push({
        state: humanDone(item, "pair") ? "done" : humanQueued(item) ? "pending" : "off",
        label: humanDone(item, "pair")
          ? "人工对比已完成"
          : humanQueued(item)
            ? "人工对比未完成"
            : "人工对比不在本轮题单",
      });
    }
    return list;
  };

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const rows = items ?? [];
    if (keyword === "") return rows;
    return rows.filter((row) => row.item.toLowerCase().includes(keyword));
  }, [items, query]);

  // 首选与跟随：列表到了没选中就选第一行。
  useEffect(() => {
    if (
      (selected === null || !filtered.some((row) => row.item === selected)) &&
      filtered.length > 0
    ) {
      setSelected(filtered[0]?.item ?? null);
    }
  }, [filtered, selected]);

  const position = filtered.findIndex((row) => row.item === selected);
  const current = (position >= 0 ? filtered[position] : null) ?? null;

  // caption 对照：换素材即读全部池批次（并发、过期不落地）。
  useEffect(() => {
    if (current === null) {
      setCaptions([]);
      return;
    }
    let cancelled = false;
    const item = current.item;
    setCaptions(
      pool.map((row) => ({
        batchSeq: row.seq,
        label: row.label,
        benchmark: row.benchmark,
        text: null,
        failed: false,
      })),
    );
    async function load(): Promise<void> {
      const loaded = await Promise.all(
        pool.map(async (row) => {
          try {
            const text = await api.readCaption(wid, `s${row.seq}`, item);
            return { ...row, text, failed: false };
          } catch {
            return { ...row, text: null, failed: true };
          }
        }),
      );
      if (!cancelled) {
        setCaptions(
          loaded.map((row) => ({
            batchSeq: row.seq,
            label: row.label,
            benchmark: row.benchmark,
            text: row.text,
            failed: row.failed,
          })),
        );
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [wid, current, pool]);

  const assetUrl =
    current === null
      ? null
      : `/api/workdirs/${encodeURIComponent(wid)}/items/${encodeURIComponent(current.item)}/asset`;
  const isVideo = current?.media === "video";

  return (
    <div className="mt-2 flex h-full min-h-0 gap-0" data-testid="judge-items-view">
      {/* 左列：素材清单（搜索＋行） */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-border">
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="text-t-md font-medium text-text-1">素材</span>
        </div>
        <div className="relative px-3 pb-2">
          <SearchIcon className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-n-400" />
          <Input
            type="search"
            aria-label="搜索人工样本"
            placeholder="搜索人工样本"
            className="pl-8"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {filtered.map((row) => {
            const squares = squaresOf(row.item);
            const Icon = MEDIA_ICON[row.media] ?? FileIcon;
            return (
              <button
                key={row.item}
                type="button"
                aria-current={row.item === selected || undefined}
                className={cn(
                  "mx-2 my-0.5 flex w-[calc(100%-16px)] items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-t-sm hover:bg-accent",
                  row.item === selected &&
                    "border-primary/30 bg-primary/8 text-primary dark:bg-primary/22",
                )}
                onClick={() => setSelected(row.item)}
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border bg-card text-n-500">
                  <Icon className="size-3.5" />
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    row.item === selected ? "text-primary" : "text-text-2",
                  )}
                  title={row.item}
                >
                  {row.name}
                </span>
                <span
                  className={cn(
                    "grid shrink-0 gap-[2px]",
                    squares.length > 3 ? "grid-cols-2" : "grid-cols-1",
                  )}
                >
                  {squares.map((square, index) => (
                    <ActivitySquare
                      // biome-ignore lint/suspicious/noArrayIndexKey: 活动方块组是位置性槽位（judge 维/对×人工维/对的固定位次），位次即身份
                      key={index}
                      state={square.state}
                      label={square.label}
                    />
                  ))}
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="px-3 py-4 text-t-sm text-n-500">
              {items === null ? "正在读取…" : "没有匹配的素材"}
            </p>
          )}
        </div>
      </aside>
      {/* 右画布：画布头＋舞台＋caption 对照 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 px-4 py-2">
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="min-w-0 truncate text-t-md font-medium text-text-1">
              {current?.name ?? "未选择素材"}
            </span>
            {assetUrl !== null && (
              <a
                href={assetUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="新窗口打开素材"
                className="shrink-0 text-n-400 hover:text-text-2"
              >
                <ExternalLinkIcon className="size-4" />
              </a>
            )}
          </span>
          <span className="text-t-sm text-n-500">
            {position + 1} / {filtered.length}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-label="上一条"
            disabled={position <= 0}
            onClick={() => setSelected(filtered[position - 1]?.item ?? null)}
          >
            <ArrowUpIcon />
            上一条
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="下一条"
            disabled={position < 0 || position >= filtered.length - 1}
            onClick={() => setSelected(filtered[position + 1]?.item ?? null)}
          >
            下一条
            <ArrowDownIcon />
          </Button>
        </div>
        {assetUrl !== null && (
          <div className="mx-4 flex h-[44vh] min-h-[100px] shrink-0 items-center justify-center rounded-xl border border-border bg-n-100 p-3">
            {isVideo ? (
              <video
                src={assetUrl}
                controls
                muted
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <img
                src={assetUrl}
                alt={current?.name ?? ""}
                className="max-h-full max-w-full object-contain"
              />
            )}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-x-auto px-4 py-3">
          <div className="flex min-w-max gap-3">
            {captions.map((slot) => (
              <div
                key={slot.batchSeq}
                className="flex w-[180px] shrink-0 flex-col gap-2 rounded-lg border border-border bg-card p-3"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="min-w-0 flex-1 truncate text-t-sm font-medium text-text-1"
                    title={slot.label}
                  >
                    {slot.label}
                  </span>
                  {slot.benchmark && (
                    <span className="shrink-0 rounded-full bg-ok-bg px-2 py-0.5 text-t-xs font-medium text-ok-ink">
                      基准
                    </span>
                  )}
                </div>
                <p className="min-h-0 flex-1 overflow-y-auto text-t-sm leading-(--lh-loose) text-text-2">
                  {slot.text === null
                    ? slot.failed
                      ? "该批次暂无描述"
                      : "正在读取…"
                    : slot.text}
                </p>
              </div>
            ))}
            {current === null && (
              <p className="text-t-sm text-n-500">
                在左列选择素材查看各批次 caption 对照。
              </p>
            )}
          </div>
        </div>
        {/* judge 逐条读数与理由段：条目级评分视图（items）端点未设，随走查定形。 */}
      </div>
    </div>
  );
}
