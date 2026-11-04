/**
 * 评测设置（13 页稿）：打分批次的配置表单——六张独立白卡（评测模式→评测对象→
 * 裁判配置→评分维度与 Schema→对比排名→报告口径），动线照打标页「新建批次」：
 * 头行＝返回主页面＋页题＋消息槽＋行尾「保存」主钮；新建＝空白表单、编辑＝带入
 * 既有配置；保存后发车归主页面运行组（本页不发起运行）。
 *
 * 与打标批次的本质区别：打标批次创建即冻结，打分批次配置可反复改、保存重跑
 * 出新报告——本页保存走 POST（新建）或 PATCH（配置全量替换）。
 */
import { ArrowLeftIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../api";
import type { components } from "../../../api-types.gen";
import { Button } from "../../../components/ui/button";
import { reportError } from "../../../lib/feedback";
import { cn } from "../../../lib/utils";
import { DimensionsCard } from "./DimensionsCard";
import {
  type ConfigCarry,
  canSave,
  draftOf,
  emptyDraft,
  NO_INTERVENTION_HUMAN,
  nextEvalBatchName,
  payloadOf,
} from "./eval-config-form";
import { JudgesCard } from "./JudgesCard";
import { ModeCard, PairwiseCard, ReportCard } from "./ModeCards";
import { SubjectsCard } from "./SubjectsCard";

type BatchView = components["schemas"]["BatchView"];
type EvalBatchView = components["schemas"]["EvalBatchView"];
type StrategyView = components["schemas"]["StrategyView"];

interface Props {
  wid: string;
  /** 编辑对象；null＝新建（空白表单）。 */
  batch: EvalBatchView | null;
  /** 同工作目录的既有打分批次（新批次缺省名 j<N> 从这推）。 */
  existing: readonly EvalBatchView[];
  onBack: () => void;
  /** 保存成功（新建或编辑同款回执）。 */
  onSaved: (view: EvalBatchView) => void;
}

export function EvalSettings({ wid, batch, existing, onBack, onSaved }: Props) {
  const [batches, setBatches] = useState<BatchView[] | null>(null);
  const [strategies, setStrategies] = useState<StrategyView[] | null>(null);
  const [listsError, setListsError] = useState("");
  const [draft, setDraft] = useState(() =>
    batch === null ? emptyDraft() : draftOf(batch.config),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const saveRevision = useRef(0);

  useEffect(() => {
    const current = ++saveRevision.current;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const [batchList, strategyList] = await Promise.all([
          api.listBatches(wid),
          api.listStrategies(),
        ]);
        if (cancelled || current !== saveRevision.current) return;
        setBatches(batchList);
        setStrategies(strategyList);
      } catch (reason) {
        if (cancelled || current !== saveRevision.current) return;
        setListsError(reportError(reason) ?? "");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [wid]);

  // 保存时原样携带、设置页不编辑的三件（新建＝不介入缺省）。
  const carry: ConfigCarry =
    batch === null
      ? { human: NO_INTERVENTION_HUMAN, datasetSource: null, datasetLicense: null }
      : {
          human: batch.config.human,
          datasetSource: batch.config.dataset_source ?? null,
          datasetLicense: batch.config.dataset_license ?? null,
        };
  const ready = canSave(draft);

  const message =
    saveError !== ""
      ? { role: "alert" as const, tone: "text-bad-ink", text: saveError }
      : listsError !== ""
        ? { role: "alert" as const, tone: "text-bad-ink", text: listsError }
        : saving
          ? { role: "status" as const, tone: "text-n-500", text: "正在保存…" }
          : null;

  async function runSave(): Promise<void> {
    if (!ready || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const config = payloadOf(draft, carry);
      const view =
        batch === null
          ? await api.createEvalBatch(wid, {
              config,
              description: "",
              name: nextEvalBatchName(existing),
            })
          : await api.patchEvalBatch(wid, batch.id, { config });
      // 基准位只置位、不复位：本配置选了基准＝该批次产物按「摆放的参照」对待
      // （禁跑批，flag 落打标 state.json）。复位不在本页——旧参照可能仍被其他
      // 打分批次引用，撤基准位属批次管理动作。
      if (
        draft.benchmark !== null &&
        batches !== null &&
        !batches.some((entry) => entry.seq === draft.benchmark && entry.benchmark)
      ) {
        await api.setBatchBenchmark(wid, `s${draft.benchmark}`, true);
      }
      onSaved(view);
    } catch (reason) {
      setSaveError(reportError(reason) ?? "");
      setSaving(false);
    }
  }

  const inert = saving;

  return (
    <section className="h-full overflow-y-auto px-6 pt-4 pb-6" aria-label="评测设置">
      <header className="mb-4 flex items-center gap-3">
        <Button
          variant="ghost"
          size="lg"
          aria-label="返回主页面"
          disabled={inert}
          onClick={onBack}
        >
          <ArrowLeftIcon />
          返回主页面
        </Button>
        <h1 className="shrink-0 text-t-xl font-medium leading-(--lh-tight) text-text-1">
          评测设置
        </h1>
        {message && (
          <span
            role={message.role}
            className={cn("min-w-0 flex-1 truncate text-t-sm", message.tone)}
          >
            {message.text}
          </span>
        )}
        <Button
          variant="default"
          size="lg"
          className="ml-auto"
          disabled={!ready}
          aria-disabled={saving || undefined}
          onClick={() => void runSave()}
        >
          保存
        </Button>
      </header>
      <div className="flex min-w-0 flex-col gap-4" data-testid="eval-settings-form">
        <ModeCard
          mode={draft.mode}
          inert={inert}
          onModeChange={(mode) => setDraft((prev) => ({ ...prev, mode }))}
        />
        <SubjectsCard
          batches={batches ?? []}
          benchmark={draft.benchmark}
          candidates={draft.candidates}
          inert={inert}
          onBenchmarkChange={(seq) => setDraft((prev) => ({ ...prev, benchmark: seq }))}
          onCandidatesChange={(seqs) =>
            setDraft((prev) => ({ ...prev, candidates: seqs }))
          }
        />
        <JudgesCard
          strategies={strategies ?? []}
          judges={draft.judges}
          inert={inert}
          onChange={(judges) => setDraft((prev) => ({ ...prev, judges }))}
        />
        {draft.mode !== "pairwise" && (
          <DimensionsCard
            dimensions={draft.dimensions}
            inert={inert}
            onChange={(dimensions) => setDraft((prev) => ({ ...prev, dimensions }))}
          />
        )}
        {draft.mode !== "dimension" && (
          <PairwiseCard
            limit={draft.pairwiseLimit}
            dualOrder={draft.dualOrder}
            dualOrderRatio={draft.dualOrderRatio}
            inert={inert}
            onLimitChange={(value) =>
              setDraft((prev) => ({ ...prev, pairwiseLimit: value }))
            }
            onDualOrderChange={(value) =>
              setDraft((prev) => ({ ...prev, dualOrder: value }))
            }
            onDualOrderRatioChange={(value) =>
              setDraft((prev) => ({ ...prev, dualOrderRatio: value }))
            }
          />
        )}
        <ReportCard />
      </div>
    </section>
  );
}
