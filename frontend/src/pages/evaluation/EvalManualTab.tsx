/**
 * 人工质检标签页：按素材逐条查看候选产物，并录入/覆盖人工维度打分或两两对比结果。
 */

import type { ReactElement } from "react";
import { useEffect, useMemo, useState } from "react";
import type {
  EvalConfigPayload,
  EvalItemSummaryView,
  ManualScoreRequest,
} from "../../api";
import { Button } from "../../components/ui/button";

export interface EvalManualTabProps {
  config: EvalConfigPayload;
  items: readonly EvalItemSummaryView[];
  saving: boolean;
  onSubmitScore: (payload: ManualScoreRequest) => Promise<void>;
}

export function EvalManualTab({
  config,
  items,
  saving,
  onSubmitScore,
}: EvalManualTabProps): ReactElement {
  const [selectedItemKey, setSelectedItemKey] = useState<string>(items[0]?.item ?? "");
  const candidates = config.candidates ?? [];
  const dimensions = config.dimensions ?? [];
  const mode = config.mode ?? "dimension";

  const currentItem = useMemo(
    () => items.find((row) => row.item === selectedItemKey) ?? items[0] ?? null,
    [items, selectedItemKey],
  );

  const [dimBatchSeq, setDimBatchSeq] = useState<number>(candidates[0] ?? 1);
  const [dimScores, setDimScores] = useState<Record<string, boolean | number>>({});
  const [dimReason, setDimReason] = useState("");

  const [pairA, setPairA] = useState<number>(candidates[0] ?? 1);
  const [pairB, setPairB] = useState<number>(candidates[1] ?? candidates[0] ?? 1);
  const [pairWinner, setPairWinner] = useState<"a" | "b" | "tie">("tie");
  const [pairReason, setPairReason] = useState("");

  useEffect(() => {
    if (candidates.length > 0 && !candidates.includes(dimBatchSeq)) {
      setDimBatchSeq(candidates[0] ?? 1);
    }
    if (candidates.length >= 2) {
      const nextA = candidates.includes(pairA) ? pairA : (candidates[0] ?? 1);
      if (nextA !== pairA) setPairA(nextA);
      if (!candidates.includes(pairB) || pairB === nextA) {
        const nextB = candidates.find((c) => c !== nextA) ?? candidates[0] ?? 1;
        setPairB(nextB);
      }
    }
  }, [candidates, dimBatchSeq, pairA, pairB]);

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
    if (!currentItem || pairA === pairB) return;
    const lo = Math.min(pairA, pairB);
    const hi = Math.max(pairA, pairB);
    const existing = currentItem.human_pairwise.find(
      (r) => r.pair_a === lo && r.pair_b === hi,
    );
    if (!existing) {
      setPairWinner("tie");
      setPairReason("");
      return;
    }
    const flipped = pairA > pairB;
    const mappedWinner: "a" | "b" | "tie" =
      existing.winner === "tie"
        ? "tie"
        : flipped
          ? existing.winner === "a"
            ? "b"
            : "a"
          : existing.winner;
    setPairWinner(mappedWinner);
    setPairReason(existing.reason);
  }, [currentItem, pairA, pairB]);

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-t-sm text-text-3">
        当前工作目录暂无可质检素材，请先导入素材并配置候选批次。
      </div>
    );
  }

  const handleSaveDimension = async () => {
    if (!currentItem) return;
    await onSubmitScore({
      kind: "dimension",
      item: currentItem.item,
      batch_seq: dimBatchSeq,
      scores: dimScores,
      reason: dimReason,
    });
  };

  const handleSavePairwise = async () => {
    if (!currentItem) return;
    await onSubmitScore({
      kind: "pairwise",
      item: currentItem.item,
      pair_a: pairA,
      pair_b: pairB,
      winner: pairWinner,
      reason: pairReason,
    });
  };

  const showDim = mode === "dimension" || mode === "both";
  const showPair = (mode === "pairwise" || mode === "both") && candidates.length >= 2;

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <aside className="rounded-lg border border-border bg-card p-2">
        <div className="px-2 py-1 text-t-xs font-medium text-text-3">
          素材列表 ({items.length})
        </div>
        <div className="mt-1 max-h-[520px] space-y-1 overflow-y-auto">
          {items.map((row) => {
            const active = row.item === currentItem?.item;
            const humanCount =
              Object.keys(row.human_dimensions).length + row.human_pairwise.length;
            return (
              <button
                key={row.item}
                type="button"
                onClick={() => setSelectedItemKey(row.item)}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-t-sm ${
                  active
                    ? "bg-accent font-medium text-text-1"
                    : "text-text-2 hover:bg-accent/60"
                }`}
              >
                <span className="truncate">{row.name}</span>
                {humanCount > 0 ? (
                  <span className="ml-2 shrink-0 text-t-xs text-text-3">
                    已评 {humanCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </aside>

      {currentItem ? (
        <div className="space-y-4">
          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="text-t-md font-medium text-text-1">{currentItem.name}</h3>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {candidates.map((seq) => (
                <div
                  key={seq}
                  className="rounded-md border border-border bg-muted/40 p-3"
                >
                  <div className="text-t-xs font-medium text-text-3">批次 s{seq}</div>
                  <p className="mt-1 whitespace-pre-wrap text-t-sm text-text-1">
                    {currentItem.captions[String(seq)] ?? "（无产物）"}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {showDim && dimensions.length > 0 ? (
            <section className="rounded-lg border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-t-md font-medium text-text-1">人工维度打分</h4>
                <select
                  aria-label="人工打分批次"
                  className="h-(--h-sm) rounded-md border border-input bg-card px-2 text-t-sm text-text-1"
                  value={dimBatchSeq}
                  onChange={(e) => setDimBatchSeq(Number(e.target.value))}
                >
                  {candidates.map((seq) => (
                    <option key={seq} value={seq}>
                      批次 s{seq}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                {dimensions.map((dim) => (
                  <div
                    key={dim.name}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-t-sm text-text-1">{dim.name}</span>
                    {dim.kind === "score5" ? (
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Button
                            key={n}
                            type="button"
                            size="sm"
                            variant={dimScores[dim.name] === n ? "default" : "outline"}
                            onClick={() =>
                              setDimScores((prev) => ({ ...prev, [dim.name]: n }))
                            }
                          >
                            {n}
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={dimScores[dim.name] === true ? "default" : "outline"}
                          onClick={() =>
                            setDimScores((prev) => ({ ...prev, [dim.name]: true }))
                          }
                        >
                          是
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            dimScores[dim.name] === false ? "default" : "outline"
                          }
                          onClick={() =>
                            setDimScores((prev) => ({
                              ...prev,
                              [dim.name]: false,
                            }))
                          }
                        >
                          否
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <input
                type="text"
                aria-label="维度打分理由"
                placeholder="打分理由（选填）"
                className="h-(--h-md) w-full rounded-md border border-input bg-card px-3 text-t-sm text-text-1"
                value={dimReason}
                onChange={(e) => setDimReason(e.target.value)}
              />

              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveDimension()}
                >
                  保存维度打分
                </Button>
              </div>
            </section>
          ) : null}

          {showPair ? (
            <section className="rounded-lg border border-border bg-card p-4 space-y-3">
              <h4 className="text-t-md font-medium text-text-1">人工两两对比</h4>
              <div className="flex flex-wrap items-center gap-2 text-t-sm">
                <select
                  aria-label="对比 A 侧批次"
                  className="h-(--h-sm) rounded-md border border-input bg-card px-2 text-text-1"
                  value={pairA}
                  onChange={(e) => setPairA(Number(e.target.value))}
                >
                  {candidates.map((seq) => (
                    <option key={seq} value={seq}>
                      A: s{seq}
                    </option>
                  ))}
                </select>
                <span className="text-text-3">vs</span>
                <select
                  aria-label="对比 B 侧批次"
                  className="h-(--h-sm) rounded-md border border-input bg-card px-2 text-text-1"
                  value={pairB}
                  onChange={(e) => setPairB(Number(e.target.value))}
                >
                  {candidates.map((seq) => (
                    <option key={seq} value={seq}>
                      B: s{seq}
                    </option>
                  ))}
                </select>
                <div className="ml-auto flex gap-1">
                  {(
                    [
                      ["a", "A 胜"],
                      ["tie", "平局"],
                      ["b", "B 胜"],
                    ] as const
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      type="button"
                      size="sm"
                      variant={pairWinner === val ? "default" : "outline"}
                      onClick={() => setPairWinner(val)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                aria-label="对比打分理由"
                placeholder="对比理由（选填）"
                className="h-(--h-md) w-full rounded-md border border-input bg-card px-3 text-t-sm text-text-1"
                value={pairReason}
                onChange={(e) => setPairReason(e.target.value)}
              />

              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={saving || pairA === pairB}
                  onClick={() => void handleSavePairwise()}
                >
                  保存对比结果
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
