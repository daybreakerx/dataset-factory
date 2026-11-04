/**
 * judge 条目浏览视图（12 页「骨架」稿的可落成部分）：左列按素材列出（搜索、
 * 未完成／已完成按人工进度分组）、右画布＝素材舞台（44vh）＋caption 对照栏
 * （基准列固定在左＋候选列，横向滚动）。
 *
 * 走查项（条目级 judge 读数／理由段、行尾 judge 活动方块）：条目级评分视图
 * （items）端点未设——judge 逐条读数无 API 来源，本视图先落条目浏览与产物
 * 对照，读数段随端点走查定形（任务线在案）。人工方块吃题单进度（有 API）。
 */
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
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
}

/** 一条素材在一个批次里的 caption（null＝读取中/失败都按占位处理）。 */
interface CaptionSlot {
  batchSeq: number;
  label: string;
  benchmark: boolean;
  text: string | null;
  failed: boolean;
}

export function JudgeItemsView({ wid, batch, batches, samples, items }: Props) {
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

  // 人工进度分组（题单有 API；judge 逐条完成无 API——方块段随走查落）。
  const progress = samples?.progress ?? {};
  const humanDone = (item: string): boolean => {
    const entry = progress[item];
    if (entry === undefined) return false;
    return Boolean(entry.dimension || entry.pair);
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

  return (
    <div className="mt-2 flex h-full min-h-0 gap-0" data-testid="judge-items-view">
      {/* 左列：素材清单（搜索＋行） */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-border">
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="text-t-md font-medium text-text-1">素材</span>
          <span className="text-t-sm text-n-500">{filtered.length}</span>
        </div>
        <div className="px-3 pb-2">
          <Input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索素材"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {filtered.map((row) => (
            <button
              key={row.item}
              type="button"
              aria-current={row.item === selected || undefined}
              className={cn(
                "flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-t-sm hover:bg-accent",
                row.item === selected && "bg-accent font-medium text-text-1",
              )}
              onClick={() => setSelected(row.item)}
            >
              <span className="min-w-0 flex-1 truncate text-text-2" title={row.item}>
                {row.name}
              </span>
              {samples !== null && progress[row.item] !== undefined && (
                <span
                  role="img"
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    humanDone(row.item) ? "bg-ok-ink" : "bg-n-400",
                  )}
                  aria-label={humanDone(row.item) ? "人工已完成" : "人工未完成"}
                />
              )}
            </button>
          ))}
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
          <span className="min-w-0 flex-1 truncate text-t-md font-medium text-text-1">
            {current?.name ?? "未选择素材"}
          </span>
          <span className="text-t-sm text-n-500">
            {position + 1} / {filtered.length}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上一条"
            disabled={position <= 0}
            onClick={() => setSelected(filtered[position - 1]?.item ?? null)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下一条"
            disabled={position < 0 || position >= filtered.length - 1}
            onClick={() => setSelected(filtered[position + 1]?.item ?? null)}
          >
            <ChevronDownIcon />
          </Button>
        </div>
        {assetUrl !== null && (
          <div className="flex h-[44vh] min-h-[100px] shrink-0 items-center justify-center bg-n-100 px-4">
            <img
              src={assetUrl}
              alt={current?.name ?? ""}
              className="max-h-full max-w-full object-contain"
            />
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
                      ? "读取失败"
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
