/**
 * 评测概览三区（12 页「未开始」稿右画布）：评测对象（基准／模式／被测批次只读
 * 三行）→ 裁判与维度（策略组成一行文字）→ 评分规模（judge 与人工四路总量）
 * ＋底部操作引导句。已选批次但任何视图都没进时的默认画布。
 */

import { SettingsIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import type { EvalBatchView, EvalSamplesView } from "../../../api/eval";
import type { components } from "../../../api-types.gen";
import { Button } from "../../../components/ui/button";
import {
  type EvalPageState,
  type HumanQueueItem,
  humanTotals,
  judgeDimensionTotal,
  judgePairTotal,
  type PoolMember,
  STATE_BADGE,
} from "./activity-model";

type BatchView = components["schemas"]["BatchView"];
type StrategyView = components["schemas"]["StrategyView"];

function Row({ label, value }: { label: string; value: ReactElement | string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <span className="w-[104px] shrink-0 text-t-sm text-n-500">{label}</span>
      <span className="min-w-0 flex-1 text-t-sm text-text-2">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-t-md font-medium text-text-1">{title}</h3>
      {children}
    </section>
  );
}

const MODE_TEXT: Record<string, string> = {
  both: "维度评分＋对比排名",
  dimension: "维度评分",
  pairwise: "对比排名",
};

export function EvalOverviewPanel({
  batch,
  pageState,
  batches,
  strategies,
  samples,
  pool,
  humanQueue,
  onOpenSettings,
}: {
  batch: EvalBatchView;
  pageState: EvalPageState;
  batches: BatchView[];
  strategies: StrategyView[];
  samples: EvalSamplesView | null;
  /** 池成员产物集（null＝条目视图未知，总量行按 0 呈现并视为未知）。 */
  pool: PoolMember[] | null;
  /** 人工题单（全量＝参评全集，否则随机∪定向并集；null＝没跑过/未知）。 */
  humanQueue: HumanQueueItem[] | null;
  /** 进评测设置（概览行尾 ghost 钮，编辑当前打分批次）。 */
  onOpenSettings: () => void;
}): ReactElement {
  const config = batch.config;
  const nameOf = (seq: number | null | undefined): string => {
    if (seq === null || seq === undefined) return "";
    const entry = batches.find((item) => item.seq === seq);
    return entry === undefined ? `s${seq}` : `${entry.id} · ${entry.name}`;
  };
  const mode =
    config.dimension_scoring && config.pairwise
      ? "both"
      : config.dimension_scoring
        ? "dimension"
        : "pairwise";
  const judgeNames = config.judges
    .map((id) => strategies.find((entry) => entry.id === id)?.name ?? "（策略已删）")
    .join("、");
  const dimensionText = config.dimensions
    .map((dimension) =>
      dimension.kind === "binary"
        ? `${dimension.name}（有/无）`
        : `${dimension.name}（1–5）`,
    )
    .join("、");
  const known = pool !== null;
  const human = humanTotals(humanQueue ?? [], pool, config);
  const targetedCount = (() => {
    const targeted = samples?.targeted;
    if (targeted === null || targeted === undefined) return 0;
    const items = (targeted as { items?: unknown }).items;
    return Array.isArray(items) ? items.length : 0;
  })();

  return (
    <section
      className="mt-2 flex min-w-0 flex-col gap-6 rounded-xl border border-border bg-card p-6 shadow-(--sh-1)"
      aria-label="评测概览"
    >
      <div className="flex items-center gap-3">
        <h2 className="text-t-xl font-medium text-text-1">评测概览</h2>
        <span className={`text-t-sm ${STATE_BADGE[pageState].tone}`}>
          {batch.id} · {batch.name} · {STATE_BADGE[pageState].text}
        </span>
        <span className="flex-1" />
        <Button variant="ghost" onClick={onOpenSettings}>
          <SettingsIcon />
          评测设置
        </Button>
      </div>
      <Section title="评测对象">
        <Row
          label="基准批次"
          value={
            config.benchmark === null ? "无（候选互比）" : nameOf(config.benchmark)
          }
        />
        <Row label="评测模式" value={MODE_TEXT[mode] ?? mode} />
        <Row
          label="被测批次"
          value={config.candidates.map((seq) => nameOf(seq)).join("、")}
        />
      </Section>
      <Section title="裁判与维度">
        <Row label="裁判策略" value={judgeNames} />
        <Row label="评分维度" value={dimensionText} />
        {config.pairwise_settings?.dual_order !== undefined && config.pairwise && (
          <Row
            label="双序策略"
            value={
              config.pairwise_settings?.dual_order === "full"
                ? "全量双序"
                : config.pairwise_settings?.dual_order === "sampled"
                  ? `随机抽验双序（${config.pairwise_settings.dual_order_ratio ?? 0}%）`
                  : "不双序 · 单序随机左右"
            }
          />
        )}
      </Section>
      <Section title="评分规模">
        <Row
          label="judge 维度分"
          value={
            config.dimension_scoring && known
              ? `${judgeDimensionTotal(pool ?? [], config)} 条`
              : "未启用"
          }
        />
        <Row
          label="judge 对比"
          value={
            config.pairwise && known
              ? `${judgePairTotal(pool ?? [], config)} 对`
              : "未启用"
          }
        />
        <Row
          label="人工样本"
          value={
            config.human.full
              ? `${humanQueue?.length ?? 0} 题（全量）`
              : samples === null || samples.random.length === 0
                ? "未启用"
                : `${samples.random.length} 题（定向含 ${targetedCount}）`
          }
        />
        <Row label="人工对比" value={human.pair > 0 ? `${human.pair} 对` : "未启用"} />
      </Section>
      {pageState === "fresh" && (
        <p className="text-t-sm text-n-500">
          配置确认无误后，点右上角『开始评分』启动。
        </p>
      )}
    </section>
  );
}
