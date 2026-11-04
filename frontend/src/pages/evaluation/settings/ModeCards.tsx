/**
 * 三张小卡（13 页稿卡 1／5／6）：评测模式三选分段、对比排名（范围＋双序策略）、
 * 报告口径（只读——v1 契约对报告聚合无入口，CI 口径固定 Bootstrap 与 BT，稿上
 * 可调 select 按只读口径呈现，差异随报告稿走查对齐）。
 */
import { CfgPopSelect } from "../../../components/cfg-pop";
import { Input } from "../../../components/ui/input";
import { cn } from "../../../lib/utils";
import type { DualOrder, EvalMode } from "./eval-config-form";

/** 评测模式分段（§12 .seg 同款 tablist 形态）：两者都评居首。 */
const MODE_OPTIONS: readonly [EvalMode, string][] = [
  ["both", "两者都评"],
  ["dimension", "维度评分"],
  ["pairwise", "对比排名"],
];

const MODE_HINT: Record<EvalMode, string> = {
  both: "跑维度评分与对比排名，报告五层齐全",
  dimension: "只跑维度评分，报告不出排名层",
  pairwise: "只跑对比排名，报告不出维度层",
};

export function ModeCard({
  mode,
  inert,
  onModeChange,
}: {
  mode: EvalMode;
  inert: boolean;
  onModeChange: (mode: EvalMode) => void;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <h2 className="text-t-md font-medium text-text-1">评测模式</h2>
      <div className="flex min-w-0 items-center gap-3">
        <div
          role="tablist"
          aria-label="评测模式"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-muted p-0.5"
        >
          {MODE_OPTIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              disabled={inert}
              className={cn(
                "h-(--h-sm) rounded-md px-3 text-t-sm disabled:cursor-not-allowed disabled:text-n-400",
                mode === value
                  ? "bg-card font-medium text-text-1 shadow-(--sh-1)"
                  : "text-text-3",
              )}
              onClick={() => onModeChange(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-t-sm text-n-500">
          {MODE_HINT[mode]}
        </span>
      </div>
    </section>
  );
}

const DUAL_ORDER_OPTIONS: readonly [DualOrder, string][] = [
  ["full", "全量双序"],
  ["sampled", "随机抽验双序"],
  ["none", "不双序 · 单序随机左右"],
];

/** 对比排名卡：范围上限（空＝全量）＋双序策略三档（抽验档补比例输入，预填 0）。 */
export function PairwiseCard({
  limit,
  dualOrder,
  dualOrderRatio,
  inert,
  onLimitChange,
  onDualOrderChange,
  onDualOrderRatioChange,
}: {
  /** 对数上限；空串＝全量。 */
  limit: string;
  dualOrder: DualOrder;
  dualOrderRatio: string;
  inert: boolean;
  onLimitChange: (value: string) => void;
  onDualOrderChange: (value: DualOrder) => void;
  onDualOrderRatioChange: (value: string) => void;
}) {
  const ratioInvalid =
    dualOrder === "sampled" &&
    (!/^\d+$/.test(dualOrderRatio.trim()) ||
      Number(dualOrderRatio.trim()) < 1 ||
      Number(dualOrderRatio.trim()) > 100);
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <h2 className="text-t-md font-medium text-text-1">对比排名</h2>
      <div className="flex min-w-0 flex-wrap items-center gap-4">
        <span className="flex items-center gap-2 text-t-sm text-text-2">
          <label htmlFor="eval-pairwise-limit">pairwise 范围</label>
          <Input
            id="eval-pairwise-limit"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            className="w-24"
            value={limit}
            placeholder="全量"
            disabled={inert}
            onChange={(event) => onLimitChange(event.currentTarget.value)}
          />
          <span className="text-n-500">对</span>
        </span>
        <span className="flex items-center gap-2 text-t-sm text-text-2">
          双序策略
          <span className="w-[220px]">
            <CfgPopSelect
              ariaLabel="双序策略"
              head={null}
              emptyText="（无选项）"
              value={dualOrder}
              inert={inert}
              onSelect={(value) =>
                onDualOrderChange(
                  value === "full" || value === "none" ? value : "sampled",
                )
              }
              options={DUAL_ORDER_OPTIONS.map(([value, name]) => ({ value, name }))}
            />
          </span>
        </span>
        {dualOrder === "sampled" && (
          <span className="flex items-center gap-2 text-t-sm text-text-2">
            <label htmlFor="eval-dual-ratio">抽验比例</label>
            <Input
              id="eval-dual-ratio"
              type="number"
              min="1"
              max="100"
              step="1"
              inputMode="numeric"
              className={cn("w-20", ratioInvalid && "border-bad-bd")}
              value={dualOrderRatio}
              placeholder="0"
              disabled={inert}
              aria-invalid={ratioInvalid || undefined}
              onChange={(event) => onDualOrderRatioChange(event.currentTarget.value)}
            />
            <span className="text-n-500">%</span>
          </span>
        )}
      </div>
      {dualOrder === "sampled" && (
        <p className="text-t-sm text-n-500">
          只对抽中比例内的对做双序，其余单序、左右随机；比例 1–100。
        </p>
      )}
    </section>
  );
}

/** 报告口径卡（只读）：v1 计算口径固定——排名 BT、区间 Bootstrap 5–95 分位、
 *  多裁判各成员并列（κ 聚合口径见报告可信度层）。 */
export function ReportCard() {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <h2 className="text-t-md font-medium text-text-1">报告口径</h2>
      <dl className="flex flex-col gap-2">
        {[
          ["排名算法", "Bradley-Terry"],
          ["区间方法", "Bootstrap（5–95 分位）"],
          ["多裁判聚合", "各成员读数并列"],
        ].map(([label, value]) => (
          <div key={label} className="flex min-w-0 items-baseline gap-3">
            <dt className="w-[76px] shrink-0 text-t-sm text-n-500">{label}</dt>
            <dd className="min-w-0 flex-1 truncate text-t-sm text-text-2" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
