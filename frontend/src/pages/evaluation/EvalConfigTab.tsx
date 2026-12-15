/**
 * 评测配置标签页：候选批次勾选、评测模式、裁判策略与评测维度增删。
 */

import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import type { api, EvalConfigPayload, EvalDimensionPayload } from "../../api";
import { Button } from "../../components/ui/button";

type BatchSummary = Awaited<ReturnType<typeof api.listBatches>>[number];
type StrategySummary = Awaited<ReturnType<typeof api.listStrategies>>[number];

interface DimensionRow extends EvalDimensionPayload {
  rowId: string;
}

let nextRowSeq = 1;
function toRows(list: readonly EvalDimensionPayload[]): DimensionRow[] {
  return list.map((d) => ({ ...d, rowId: `dim-${nextRowSeq++}` }));
}

const MODE_OPTIONS: Array<{
  value: EvalConfigPayload["mode"];
  label: string;
  hint: string;
}> = [
  { value: "dimension", label: "维度评分", hint: "逐批次按维度打分" },
  { value: "pairwise", label: "两两对比", hint: "候选间盲评胜负" },
  { value: "both", label: "维度 + 对比", hint: "同时执行两类评测" },
];

export interface EvalConfigTabProps {
  config: EvalConfigPayload;
  batches: readonly BatchSummary[];
  strategies: readonly StrategySummary[];
  disabled: boolean;
  saving: boolean;
  onSave: (next: EvalConfigPayload) => Promise<void>;
}

export function EvalConfigTab({
  config,
  batches,
  strategies,
  disabled,
  saving,
  onSave,
}: EvalConfigTabProps): ReactElement {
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

  useEffect(() => {
    setCandidates(config.candidates ?? []);
    setMode(config.mode ?? "dimension");
    setJudgeStrategyId(config.judge_strategy_id ?? "");
    setDimensions(toRows(config.dimensions ?? []));
  }, [config]);

  const toggleCandidate = (seq: number) => {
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

  const removeDimension = (index: number) => {
    setDimensions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async () => {
    await onSave({
      candidates,
      judge_strategy_id: judgeStrategyId.trim() ? judgeStrategyId : null,
      mode,
      dimensions: dimensions.map((d) => ({
        name: d.name.trim(),
        kind: d.kind,
      })),
    });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-border bg-card p-4">
        <h3 className="text-t-md font-medium text-text-1">候选批次</h3>
        <p className="mt-1 text-t-sm text-text-3">
          勾选要参与评测的打标批次；两两对比至少需要 2 个候选批次。
        </p>
        {batches.length === 0 ? (
          <p className="mt-3 text-t-sm text-text-3">当前工作目录尚无打标批次。</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {batches.map((batch) => {
              const checked = candidates.includes(batch.seq);
              return (
                <label
                  key={batch.seq}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 py-1.5 text-t-sm text-text-1"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleCandidate(batch.seq)}
                  />
                  <span>
                    s{batch.seq} · {batch.name}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <h3 className="text-t-md font-medium text-text-1">评测模式</h3>
          <div className="mt-3 space-y-2">
            {MODE_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className="flex cursor-pointer items-center justify-between rounded-md border border-input px-3 py-2 text-t-sm"
              >
                <span className="flex items-center gap-2 text-text-1">
                  <input
                    type="radio"
                    name="eval-mode"
                    value={opt.value}
                    checked={mode === opt.value}
                    disabled={disabled}
                    onChange={() => setMode(opt.value)}
                  />
                  <span>{opt.label}</span>
                </span>
                <span className="text-t-xs text-text-3">{opt.hint}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <h3 className="text-t-md font-medium text-text-1">AI 裁判策略</h3>
          <p className="mt-1 text-t-sm text-text-3">
            仅启动 AI 自动评测时需要；纯人工质检可留空。
          </p>
          <select
            aria-label="AI 裁判策略"
            className="mt-3 h-(--h-md) w-full rounded-md border border-input bg-card px-3 text-t-sm text-text-1"
            value={judgeStrategyId}
            disabled={disabled}
            onChange={(e) => setJudgeStrategyId(e.target.value)}
          >
            <option value="">不指定（仅人工质检）</option>
            {strategies.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-t-md font-medium text-text-1">评测维度</h3>
            <p className="mt-1 text-t-sm text-text-3">
              支持 1–5 分制（score5）与是非判断（binary）；“理由”为系统保留名。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={addDimension}
          >
            添加维度
          </Button>
        </div>

        <div className="mt-3 space-y-2">
          {dimensions.length === 0 ? (
            <p className="text-t-sm text-text-3">尚未添加评测维度。</p>
          ) : (
            dimensions.map((dim, idx) => (
              <div key={dim.rowId} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label={`维度名 ${idx + 1}`}
                  placeholder="如：准确性 / 画面风格 / 无幻觉"
                  className="h-(--h-md) min-w-48 flex-1 rounded-md border border-input bg-card px-3 text-t-sm text-text-1"
                  value={dim.name}
                  disabled={disabled}
                  onChange={(e) => updateDimension(idx, { name: e.target.value })}
                />
                <select
                  aria-label={`维度刻度 ${idx + 1}`}
                  className="h-(--h-md) rounded-md border border-input bg-card px-3 text-t-sm text-text-1"
                  value={dim.kind}
                  disabled={disabled}
                  onChange={(e) =>
                    updateDimension(idx, {
                      kind: e.target.value as EvalDimensionPayload["kind"],
                    })
                  }
                >
                  <option value="score5">1–5 分制</option>
                  <option value="binary">是非判断</option>
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => removeDimension(idx)}
                >
                  移除
                </Button>
              </div>
            ))
          )}
        </div>
      </section>

      <div className="flex justify-end">
        <Button
          type="button"
          disabled={disabled || saving}
          onClick={() => void handleSubmit()}
        >
          {saving ? "保存中…" : "保存配置"}
        </Button>
      </div>
    </div>
  );
}
