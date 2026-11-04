/**
 * 评测概览（12 页「未开始」稿，双栏）：左列＝人工样本（未跑＝空态「尚未生成」，
 * 跑过＝题单摘要＋清单）；右画布＝评测对象（基准／模式／被测批次子节）→
 * 裁判与维度（策略／端点／提示词／技能／维度五行）→ 评分规模（judge 两路＋
 * 人工两路，配置驱动的计划值、跑过换实际题单值）＋底部操作引导句。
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
  pairsPerItem,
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

function Section({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <h3 className="shrink-0 text-t-md font-medium text-text-1">{title}</h3>
        {summary !== undefined && (
          <span className="min-w-0 truncate text-t-xs text-n-400">{summary}</span>
        )}
      </div>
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
  const judgeStrategies = config.judges.map(
    (id) => strategies.find((entry) => entry.id === id) ?? null,
  );
  const judgeNames = judgeStrategies
    .map((entry) => entry?.name ?? "（策略已删）")
    .join("、");
  const endpointText = judgeStrategies
    .map((entry) => entry?.endpoint_name ?? "—")
    .join("、");
  const promptText = judgeStrategies
    .map((entry) => entry?.prompt_name ?? "—")
    .join("、");
  const skillsText = judgeStrategies
    .map((entry) => (entry?.skill_names ?? []).join("／") || "—")
    .join("、");
  const dimensionText = config.dimensions
    .map((dimension) =>
      dimension.kind === "binary"
        ? `${dimension.name}（有/无）`
        : `${dimension.name}（1–5）`,
    )
    .join("、");

  const known = pool !== null;
  const members = pool ?? [];
  const dimTotal = judgeDimensionTotal(members, config);
  const pairTotal = judgePairTotal(members, config);
  const human = humanTotals(humanQueue ?? [], pool, config);

  // 人工样本读数：跑过＝实际题单（随机∪定向并集＋重叠）；没跑＝配置计划值
  // （全量＝参评全集；否则按通道配置数）。不介入＝「未启用」（规格板 States）。
  const targetedStems = (() => {
    const targeted = samples?.targeted;
    if (targeted === null || targeted === undefined) return null;
    const items = (targeted as { items?: unknown }).items;
    return Array.isArray(items) ? (items as string[]) : null;
  })();
  const randomOnlyCount =
    samples === null
      ? 0
      : samples.random.length -
        (targetedStems?.filter((stem) => samples.random.includes(stem)).length ?? 0);
  const sampleText = config.human.full
    ? `${humanQueue?.length ?? 0} 题（全量）`
    : samples?.run_id != null && samples.random.length > 0
      ? `${samples.random.length} 题（随机 ${randomOnlyCount}＋定向 ${targetedStems?.length ?? 0}）`
      : config.human.random_enabled || config.human.targeted_enabled
        ? `计划 ${(config.human.random_count ?? 0) + (config.human.targeted_count ?? 0)} 题（随机 ${config.human.random_count ?? 0}＋定向 ${config.human.targeted_count ?? 0}）`
        : "未启用";
  const sampleHead =
    humanQueue === null || humanQueue.length === 0
      ? "人工样本 · 尚未生成"
      : `人工样本 · ${humanQueue.length} 题`;

  return (
    <div className="mt-2 flex min-w-0 items-stretch gap-4">
      {/* 左列：人工样本（未开始稿＝空态；跑过＝题单清单）。 */}
      <aside className="flex w-[264px] shrink-0 flex-col rounded-xl border border-border bg-card shadow-(--sh-1)">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <span className="text-t-md font-medium text-text-1">{sampleHead}</span>
        </div>
        {humanQueue === null ? (
          <p className="flex flex-1 flex-col items-center justify-center gap-1 px-4 py-10 text-center">
            <span className="text-t-sm text-text-2">人工样本尚未生成</span>
            <span className="text-t-sm text-n-500">开始评分后生成</span>
          </p>
        ) : (
          <div className="flex max-h-[420px] min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 py-2">
            {humanQueue.map((entry) => (
              <span
                key={entry.item}
                className="truncate rounded-md px-2 py-1 text-t-sm text-text-2"
                title={entry.item}
              >
                {entry.item}
              </span>
            ))}
            {humanQueue.length === 0 && (
              <p className="px-2 py-3 text-t-sm text-n-500">本轮题单为空</p>
            )}
          </div>
        )}
      </aside>
      {/* 右画布：评测概览三区。 */}
      <section className="flex min-w-0 flex-1 flex-col gap-6 p-6" aria-label="评测概览">
        <div className="flex items-center gap-3">
          <h2 className="text-t-xl font-medium text-text-1">评测概览</h2>
          <span className="min-w-0 flex-1" />
          <span className={`text-t-sm ${STATE_BADGE[pageState].tone}`}>
            打分批次 {batch.name} · {STATE_BADGE[pageState].text}
          </span>
          <Button variant="ghost" onClick={onOpenSettings}>
            <SettingsIcon />
            评测设置
          </Button>
        </div>
        <Section
          title="评测对象"
          summary={`基准 ${config.benchmark === null ? "无" : nameOf(config.benchmark)} · 候选 ${config.candidates.length} 个`}
        >
          <Row
            label="基准批次"
            value={
              config.benchmark === null ? "无（候选互比）" : nameOf(config.benchmark)
            }
          />
          <Row label="评测模式" value={MODE_TEXT[mode] ?? mode} />
          <div className="mt-1 flex flex-col">
            <span className="text-t-sm font-medium text-text-2">被测批次</span>
            <div className="mt-1 flex flex-col">
              {config.candidates.map((seq) => {
                const entry = batches.find((item) => item.seq === seq);
                return (
                  <div
                    key={seq}
                    className="flex items-center gap-3 border-b border-border py-1.5 last:border-b-0"
                  >
                    <span className="min-w-0 flex-1 truncate text-t-sm text-text-2">
                      {nameOf(seq)}
                      {entry?.description ? (
                        <span className="ml-2 text-t-xs text-n-400">
                          {entry.description}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-t-sm text-n-500">
                      {entry?.product_count ?? "—"} 条
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </Section>
        <Section
          title="裁判与维度"
          summary={`${config.judges.length} 名裁判 · ${config.dimensions.length} 个维度`}
        >
          <Row label="裁判策略" value={judgeNames} />
          <Row label="端点配置" value={endpointText} />
          <Row label="judge 提示词" value={promptText} />
          <Row label="评判技能" value={skillsText} />
          <Row label="评分维度" value={dimensionText} />
        </Section>
        <Section
          title="评分规模"
          summary={`judge ${dimTotal} 条 + ${pairTotal} 对 · 人工 ${humanQueue?.length ?? 0} 题`}
        >
          <Row
            label="judge 维度分"
            value={config.dimension_scoring && known ? `${dimTotal} 条` : "未启用"}
          />
          <Row
            label="judge 对比评估"
            value={config.pairwise && known ? `${pairTotal} 对` : "未启用"}
          />
          <Row label="人工样本" value={sampleText} />
          <Row
            label="人工对比评估"
            value={
              config.human.pairwise_manual && human.pair > 0
                ? `${human.pair} 对`
                : "未启用"
            }
          />
        </Section>
        {pageState === "fresh" && (
          <p className="text-t-sm text-n-500">
            配置确认无误后，点右上角『开始评分』启动。
          </p>
        )}
        {pageState === "fresh" && config.pairwise && pairsPerItem(config) === 0 && (
          <p className="text-t-sm text-warn-ink">
            对比排名需要至少两个池成员有产物——当前只有 1 个，judge 对比为 0 对。
          </p>
        )}
      </section>
    </div>
  );
}
