/**
 * 评测配置弹窗：基于 DialogShell 承载候选批次勾选、评测模式、评测维度（含快捷预设）与 AI 裁判策略。
 */

import { CheckIcon, PlusIcon } from "lucide-react";
import type { ReactElement } from "react";
import { useEffect, useMemo, useState } from "react";
import type { EvalConfigPayload, EvalDimensionPayload } from "../../api";
import { DialogShell } from "../../components/dialog-shell";
import { TrashIcon } from "../../components/icons";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { cn } from "../../lib/utils";
import {
  type BatchSummary,
  DIMENSION_PRESETS,
  isEvalConfigEqual,
  normalizeEvalConfig,
  type StrategySummary,
  validateEvalConfig,
} from "./eval-helpers";

interface DimensionRow extends EvalDimensionPayload {
  rowId: string;
}

let nextRowSeq = 1;
function toRows(list: readonly EvalDimensionPayload[]): DimensionRow[] {
  return list.map((d) => ({ ...d, rowId: `dim-${nextRowSeq++}` }));
}

const NO_JUDGE = "__none__";

const MODE_OPTIONS: ReadonlyArray<{
  value: EvalConfigPayload["mode"];
  label: string;
  hint: string;
}> = [
  { value: "dimension", label: "维度打分", hint: "逐批次按维度打分" },
  { value: "pairwise", label: "两两对比", hint: "候选间盲评胜负（需 ≥2 候选）" },
  { value: "both", label: "维度 + 对比", hint: "同时执行维度打分与两两对比" },
];

export interface EvalConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: EvalConfigPayload;
  batches: readonly BatchSummary[];
  strategies: readonly StrategySummary[];
  disabled: boolean;
  saving: boolean;
  onSave: (next: EvalConfigPayload) => Promise<boolean>;
}

export function EvalConfigDialog({
  open,
  onOpenChange,
  config,
  batches,
  strategies,
  disabled,
  saving,
  onSave,
}: EvalConfigDialogProps): ReactElement {
  const [candidates, setCandidates] = useState<number[]>(config.candidates ?? []);
  const [mode, setMode] = useState<EvalConfigPayload["mode"]>(
    config.mode ?? "dimension",
  );
  const [judgeStrategyId, setJudgeStrategyId] = useState<string>(
    config.judge_strategy_id ?? "",
  );
  const [dimensions, setDimensions] = useState<DimensionRow[]>(() =>
    toRows(config.dimensions ?? []),
  );

  // 每次打开弹窗或外部 config 更新时重置局部表单，保证脏态准确
  useEffect(() => {
    if (!open) return;
    setCandidates(config.candidates ?? []);
    setMode(config.mode ?? "dimension");
    setJudgeStrategyId(config.judge_strategy_id ?? "");
    setDimensions(toRows(config.dimensions ?? []));
  }, [open, config]);

  const draftConfig = useMemo<EvalConfigPayload>(
    () => ({
      candidates,
      judge_strategy_id: judgeStrategyId.trim() ? judgeStrategyId.trim() : null,
      mode,
      dimensions: dimensions.map((d) => ({ name: d.name, kind: d.kind })),
      low_score_threshold: config.low_score_threshold ?? 3.5,
    }),
    [candidates, judgeStrategyId, mode, dimensions, config.low_score_threshold],
  );

  const isDirty = useMemo(
    () => !isEvalConfigEqual(draftConfig, config),
    [draftConfig, config],
  );
  const validationError = useMemo(() => validateEvalConfig(draftConfig), [draftConfig]);

  const toggleCandidate = (seq: number) => {
    if (disabled) return;
    setCandidates((prev) =>
      prev.includes(seq)
        ? prev.filter((item) => item !== seq)
        : [...prev, seq].sort((a, b) => a - b),
    );
  };

  const updateDimension = (index: number, patch: Partial<EvalDimensionPayload>) => {
    setDimensions((prev) =>
      prev.map((dim, idx) => (idx === index ? { ...dim, ...patch } : dim)),
    );
  };

  const addDimension = () => {
    setDimensions((prev) => [
      ...prev,
      { name: "", kind: "score5", rowId: `dim-${nextRowSeq++}` },
    ]);
  };

  const addPresetDimension = (preset: EvalDimensionPayload) => {
    if (disabled) return;
    setDimensions((prev) => {
      if (prev.some((d) => d.name.trim() === preset.name)) {
        return prev;
      }
      return [...prev, { ...preset, rowId: `dim-${nextRowSeq++}` }];
    });
  };

  const removeDimension = (index: number) => {
    setDimensions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async () => {
    if (disabled || saving || !isDirty || validationError !== null) return;
    const ok = await onSave(normalizeEvalConfig(draftConfig));
    if (ok) {
      onOpenChange(false);
    }
  };

  const needsDimensions = mode === "dimension" || mode === "both";
  const existingDimNames = new Set(dimensions.map((d) => d.name.trim()));

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title="评测配置"
      description="选择参与对比的候选批次、评测模式、评测维度与 AI 裁判策略。"
      headNote={
        disabled ? "AI 评测运行中，暂不可修改配置" : (validationError ?? undefined)
      }
      footLine
      flight={saving}
      className="flex max-h-[85vh] flex-col sm:max-w-(--w-modal-680)"
      cancel={{
        label: "取消",
        onClick: () => onOpenChange(false),
      }}
      confirm={{
        label: saving ? "保存中…" : "保存配置",
        disabled: disabled || !isDirty || validationError !== null,
        onClick: () => void handleSubmit(),
      }}
    >
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
        {/* 候选批次 */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-t-md font-medium text-text-1">候选批次</h4>
            <span className="text-t-xs text-text-4">
              已选 {candidates.length} / {batches.length}
            </span>
          </div>
          {batches.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-n-50 px-4 py-3 text-t-sm text-text-3">
              当前工作目录尚无打标批次，请先在打标页创建批次。
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {batches.map((batch) => {
                const checked = candidates.includes(batch.seq);
                return (
                  <label
                    key={batch.seq}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                      disabled && "cursor-not-allowed opacity-60",
                      checked
                        ? "border-primary bg-primary/8 text-text-1 dark:bg-primary/18"
                        : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent/50",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleCandidate(batch.seq)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-t-xs font-medium text-text-2">
                          s{batch.seq}
                        </span>
                        <span className="truncate text-t-sm font-medium text-text-1">
                          {batch.name}
                        </span>
                      </div>
                      <p className="mt-1 text-t-xs text-text-4">
                        已完成 {batch.product_count ?? 0} 条产物
                      </p>
                    </div>
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded border transition-colors",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card text-transparent",
                      )}
                      aria-hidden="true"
                    >
                      <CheckIcon className="size-3.5" />
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </section>

        {/* 评测模式 */}
        <section className="space-y-2">
          <h4 className="text-t-md font-medium text-text-1">评测模式</h4>
          <fieldset className="grid gap-2 sm:grid-cols-3" aria-label="评测模式">
            {MODE_OPTIONS.map((opt) => {
              const selected = mode === opt.value;
              return (
                <label
                  key={opt.value}
                  className={cn(
                    "flex cursor-pointer flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors",
                    disabled && "cursor-not-allowed opacity-60",
                    selected
                      ? "border-primary bg-primary/8 text-text-1 dark:bg-primary/18"
                      : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="eval-mode"
                    value={opt.value}
                    className="sr-only"
                    checked={selected}
                    disabled={disabled}
                    onChange={() => setMode(opt.value)}
                  />
                  <span className="text-t-sm font-medium text-text-1">{opt.label}</span>
                  <span className="mt-1 text-t-xs text-text-4">{opt.hint}</span>
                </label>
              );
            })}
          </fieldset>
        </section>

        {/* 评测维度 */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-t-md font-medium text-text-1">
                评测维度
                {!needsDimensions ? (
                  <span className="ml-1.5 text-t-xs font-normal text-text-4">
                    （纯两两对比模式下可选）
                  </span>
                ) : null}
              </h4>
              <p className="text-t-xs text-text-4">
                支持 1–5 分制与是非判断；「理由」为系统保留名。
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={addDimension}
            >
              <PlusIcon aria-hidden="true" />
              添加维度
            </Button>
          </div>

          {/* 快捷预设胶囊 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-t-xs text-text-4">快捷预设：</span>
            {DIMENSION_PRESETS.map((preset) => {
              const added = existingDimNames.has(preset.name);
              const label = `${preset.name} (${preset.kind === "score5" ? "1-5" : "是/否"})`;
              return (
                <button
                  key={preset.name}
                  type="button"
                  disabled={disabled || added}
                  onClick={() => addPresetDimension(preset)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-t-xs transition-colors",
                    added
                      ? "border-ok-bd bg-ok-bg text-ok-ink"
                      : "border-input bg-card text-text-2 hover:border-n-400 hover:bg-accent",
                    "disabled:cursor-default",
                  )}
                >
                  {added ? (
                    <CheckIcon className="size-3" aria-hidden="true" />
                  ) : (
                    <PlusIcon className="size-3" aria-hidden="true" />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            {dimensions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border bg-n-50 px-3 py-2.5 text-t-sm text-text-4">
                尚未添加评测维度，可点击上方快捷预设或「添加维度」。
              </p>
            ) : (
              dimensions.map((dim, idx) => (
                <div key={dim.rowId} className="flex items-center gap-2">
                  <Input
                    type="text"
                    aria-label={`维度名 ${idx + 1}`}
                    placeholder="如：描述准确 / 细节完整 / 无幻觉"
                    className="h-(--h-md) flex-1"
                    value={dim.name}
                    disabled={disabled}
                    onChange={(e) => updateDimension(idx, { name: e.target.value })}
                  />
                  <Select
                    value={dim.kind}
                    disabled={disabled}
                    onValueChange={(val) =>
                      updateDimension(idx, {
                        kind: val as EvalDimensionPayload["kind"],
                      })
                    }
                  >
                    <SelectTrigger
                      aria-label={`维度刻度 ${idx + 1}`}
                      className="h-(--h-md) w-32 shrink-0"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="score5">1–5 分制</SelectItem>
                      <SelectItem value="binary">是非判断</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    aria-label={`移除维度 ${idx + 1}`}
                    disabled={disabled}
                    onClick={() => removeDimension(idx)}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* AI 裁判策略 */}
        <section className="space-y-2">
          <div>
            <h4 className="text-t-md font-medium text-text-1">AI 裁判策略</h4>
            <p className="text-t-xs text-text-4">留空则仅进行人工质检</p>
          </div>
          <Select
            value={judgeStrategyId || NO_JUDGE}
            disabled={disabled}
            onValueChange={(val) => setJudgeStrategyId(val === NO_JUDGE ? "" : val)}
          >
            <SelectTrigger aria-label="AI 裁判策略" className="h-(--h-md)">
              <SelectValue placeholder="不指定（仅人工质检）" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_JUDGE}>不指定（仅人工质检）</SelectItem>
              {strategies.map((st) => (
                <SelectItem key={st.id} value={st.id}>
                  {st.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>
      </div>
    </DialogShell>
  );
}
