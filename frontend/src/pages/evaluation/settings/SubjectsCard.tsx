/**
 * 评测对象卡（13 页稿卡 2）：基准批次单下拉（可选无基准＝候选互比）＋
 * 被测批次多选列表（区头全选三态钮、勾选行两行式：sN · 策略名＋产物数）。
 */
import type { components } from "../../../api-types.gen";
import { CfgPopSelect } from "../../../components/cfg-pop";
import {
  SquareCheckIcon,
  SquareFrameIcon,
  SquareMinusIcon,
} from "../../../components/icons";
import { cn } from "../../../lib/utils";
import { batchLine } from "./eval-config-form";

type BatchView = components["schemas"]["BatchView"];

interface Props {
  batches: BatchView[];
  benchmark: number | null;
  candidates: number[];
  inert: boolean;
  onBenchmarkChange: (seq: number | null) => void;
  onCandidatesChange: (seqs: number[]) => void;
}

/** 全选三态：空＝空心方框点全选；部分＝方框横杠点补齐；全＝对勾点取消。 */
function SelectAllIcon({
  state,
  inert,
  onClick,
}: {
  state: "none" | "some" | "all";
  inert: boolean;
  onClick: () => void;
}) {
  const Icon =
    state === "all"
      ? SquareCheckIcon
      : state === "some"
        ? SquareMinusIcon
        : SquareFrameIcon;
  return (
    <button
      type="button"
      className="flex h-(--h-sm) w-(--h-sm) items-center justify-center rounded-sm text-text-3 hover:bg-accent hover:text-text-1 disabled:pointer-events-none"
      aria-label={
        state === "all" ? "取消全选" : state === "some" ? "全选（部分已选）" : "全选"
      }
      disabled={inert}
      onClick={onClick}
    >
      <Icon className="size-4" />
    </button>
  );
}

export function SubjectsCard({
  batches,
  benchmark,
  candidates,
  inert,
  onBenchmarkChange,
  onCandidatesChange,
}: Props) {
  const selectable = batches.filter((batch) => batch.seq !== benchmark);
  const candidateSet = new Set(candidates);
  const selectAllState: "none" | "some" | "all" =
    candidates.length === 0
      ? "none"
      : selectable.length > 0 && candidates.length >= selectable.length
        ? "all"
        : "some";

  function toggle(seq: number): void {
    const next = new Set(candidateSet);
    if (next.has(seq)) next.delete(seq);
    else next.add(seq);
    onCandidatesChange([...next]);
  }

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <h2 className="text-t-md font-medium text-text-1">评测对象</h2>
      <div className="mt-4 flex flex-col gap-2">
        <span className="text-t-md font-medium text-text-1">基准批次（可选）</span>
        <CfgPopSelect
          ariaLabel="基准批次"
          head={null}
          value={benchmark === null ? "none" : String(benchmark)}
          inert={inert}
          onSelect={(value) =>
            onBenchmarkChange(value === "none" ? null : Number(value))
          }
          options={[
            { value: "none", name: "无基准（候选互比）" },
            ...batches.map((batch) => ({
              value: String(batch.seq),
              name: batchLine(batch),
              desc: `${batch.product_count} 条产物`,
            })),
          ]}
          emptyText="这个工作目录还没有批次"
        />
      </div>
      <div className="mt-6 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="text-t-md font-medium text-text-1">被测批次</span>
          <SelectAllIcon
            state={selectAllState}
            inert={inert || selectable.length === 0}
            onClick={() =>
              onCandidatesChange(
                selectAllState === "all" ? [] : selectable.map((batch) => batch.seq),
              )
            }
          />
        </div>
        {selectable.length === 0 && batches.length === 0 && (
          <p className="text-t-sm text-n-500">还没有可选的批次。</p>
        )}
        <ul className="flex flex-col">
          {batches.map((batch) => {
            // 基准位两来源都算不可参评：批次带持久基准位（产物＝摆放的参照），
            // 或被本配置选作基准——参照只入对战池的基准位、不当候选。
            const isBenchmark = batch.benchmark || batch.seq === benchmark;
            const checked = candidateSet.has(batch.seq);
            return (
              <li key={batch.id} className="border-b border-border last:border-b-0">
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent",
                    (inert || isBenchmark) && "cursor-not-allowed hover:bg-transparent",
                  )}
                >
                  <input
                    type="checkbox"
                    className="cb size-4 shrink-0"
                    checked={checked}
                    disabled={inert || isBenchmark}
                    onChange={() => toggle(batch.seq)}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-t-sm text-text-2",
                        isBenchmark && "text-n-400",
                      )}
                      title={batchLine(batch)}
                    >
                      {batchLine(batch)}
                    </span>
                    <span className="block truncate text-t-sm text-n-500">
                      {isBenchmark
                        ? batch.benchmark
                          ? "基准批次，不参评"
                          : "已作基准，不参评"
                        : `${batch.product_count} 条产物`}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
