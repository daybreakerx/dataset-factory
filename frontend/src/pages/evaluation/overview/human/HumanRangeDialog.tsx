/**
 * 人工范围弹窗（12 页「Docs/零件 · 人工范围弹窗」重画版）：入口＝顶栏人工
 * 设置图标。配置维度评估与对比排名共用的人工介入通道——三通道（随机抽检／
 * 定向筛查／全量，全量与另两条互斥）＋「人工打哪些」两勾选（随评测模式显隐）。
 * 保存＝PATCH 打分批次配置（human 全量替换、其余原样携带）；题单在下次运行
 * 时按新配置生成（每轮题单随运行留痕）。
 */
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { api } from "../../../../api";
import type { EvalBatchView, EvalHumanPayload } from "../../../../api/eval";
import { Button } from "../../../../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../../../components/ui/dialog";
import { Input } from "../../../../components/ui/input";
import { Switch } from "../../../../components/ui/switch";
import { reportError } from "../../../../lib/feedback";
import { cn } from "../../../../lib/utils";

interface Props {
  wid: string;
  batch: EvalBatchView;
  /** 素材总数（题数上限与时间成本行内提示）。 */
  itemCount: number | null;
  onClose: () => void;
  /** 保存成功（human 配置已落，题单在下次运行刷新）。 */
  onSaved: () => void;
}

interface Draft {
  full: boolean;
  randomEnabled: boolean;
  randomCount: string;
  targetedEnabled: boolean;
  targetedCount: string;
  dimensionManual: boolean;
  pairwiseManual: boolean;
}

function draftOf(human: EvalHumanPayload): Draft {
  return {
    full: human.full,
    randomEnabled: human.random_enabled && !human.full,
    randomCount: human.random_count === null ? "0" : String(human.random_count),
    targetedEnabled: human.targeted_enabled && !human.full,
    targetedCount: human.targeted_count === null ? "0" : String(human.targeted_count),
    dimensionManual: human.dimension_manual,
    pairwiseManual: human.pairwise_manual,
  };
}

/** 时间成本行内提示（PRD：每题 3–5 分钟）。 */
function costHint(count: number): string {
  return `约 ${Math.round((count * 3) / 60)}–${Math.round((count * 5) / 60)} 小时`;
}

export function HumanRangeDialog({ wid, batch, itemCount, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(batch.config.human));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const cap = itemCount ?? 0;

  // 全量与另两条互斥：开全量即压掉双通道开关与题数行。
  useEffect(() => {
    if (draft.full) {
      setDraft((prev) => ({ ...prev, randomEnabled: false, targetedEnabled: false }));
    }
  }, [draft.full]);

  const countInvalid = (enabled: boolean, value: string): boolean =>
    enabled &&
    (!/^\d+$/.test(value.trim()) ||
      Number(value.trim()) < 1 ||
      (cap > 0 && Number(value.trim()) > cap));
  const anyIntervention = draft.full || draft.randomEnabled || draft.targetedEnabled;
  // 与后端规则同源（EvalBatchConfig.validate）：开了人工通道就必须勾选至少一种
  // 人工活动——先在前端拦住，别等 400 聚合报（勾选随评测模式显隐，只算可见项）。
  const manualChecked =
    (batch.config.dimension_scoring && draft.dimensionManual) ||
    (batch.config.pairwise && draft.pairwiseManual);
  const manualMissing = anyIntervention && !manualChecked;
  const invalid =
    countInvalid(draft.randomEnabled, draft.randomCount) ||
    countInvalid(draft.targetedEnabled, draft.targetedCount) ||
    manualMissing;

  async function save(): Promise<void> {
    if (invalid || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await api.patchEvalBatch(wid, batch.id, {
        config: {
          ...batch.config,
          human: {
            dimension_manual:
              batch.config.dimension_scoring &&
              draft.dimensionManual &&
              anyIntervention,
            full: draft.full,
            pairwise_manual:
              batch.config.pairwise && draft.pairwiseManual && anyIntervention,
            random_count: draft.randomEnabled ? Number(draft.randomCount.trim()) : null,
            random_enabled: draft.randomEnabled,
            targeted_count: draft.targetedEnabled
              ? Number(draft.targetedCount.trim())
              : null,
            targeted_enabled: draft.targetedEnabled,
          },
        },
      });
      onSaved();
    } catch (reason) {
      setSaveError(reportError(reason) ?? "");
      setSaving(false);
    }
  }

  const costLine = (countText: string): string => {
    const value = /^\d+$/.test(countText.trim()) ? Number(countText.trim()) : 0;
    return `上限 ${cap > 0 ? `${cap} 题` : "按素材总数"} · 每题 3–5 分钟${
      value > 0 ? ` · ${costHint(value)}` : ""
    }`;
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-[520px]">
        <DialogTitle>
          人工范围
          <span className="ml-2 text-t-sm font-normal text-n-500">
            维度评估与对比排名共用 · 入口＝顶栏人工设置图标
          </span>
        </DialogTitle>
        <div className="flex flex-col gap-4">
          <span className="text-t-md font-medium text-text-1">人工介入</span>
          <p className="text-t-xs text-n-500">
            三条通道都关 = 不介入；全量与另两条互斥。
          </p>
          <ChannelRow
            title="随机抽检"
            desc="随机抽样——总体 κ／一致率只由这一组算；不依赖 judge，可先跑可并行。"
            checked={draft.randomEnabled}
            disabled={saving}
            onCheckedChange={(randomEnabled) =>
              setDraft((prev) => ({ ...prev, randomEnabled }))
            }
          />
          {!draft.full && draft.randomEnabled && (
            <CountInline
              id="eval-random-count"
              label="随机抽检题数"
              value={draft.randomCount}
              hint={costLine(draft.randomCount)}
              invalid={countInvalid(true, draft.randomCount)}
              disabled={saving}
              onChange={(value) =>
                setDraft((prev) => ({ ...prev, randomCount: value }))
              }
            />
          )}
          <ChannelRow
            title="定向筛查"
            desc="只挑 judge 认为有问题的条目（幻觉／低分／胜负分歧），读数是查准率；须等 judge 跑完生成。"
            checked={draft.targetedEnabled}
            disabled={saving}
            onCheckedChange={(targetedEnabled) =>
              setDraft((prev) => ({ ...prev, targetedEnabled }))
            }
          />
          {!draft.full && draft.targetedEnabled && (
            <CountInline
              id="eval-targeted-count"
              label="定向筛查题数"
              value={draft.targetedCount}
              hint={costLine(draft.targetedCount)}
              invalid={countInvalid(true, draft.targetedCount)}
              disabled={saving}
              onChange={(value) =>
                setDraft((prev) => ({ ...prev, targetedCount: value }))
              }
            />
          )}
          <ChannelRow
            title="全量"
            desc="全部登记素材都由人打分；开时上面两条自动关。"
            checked={draft.full}
            disabled={saving}
            onCheckedChange={(full) => setDraft((prev) => ({ ...prev, full }))}
            inline={null}
          />
          {anyIntervention && (
            <div className="flex flex-col gap-2">
              <span className="text-t-md font-medium text-text-1">人工打哪些</span>
              <p className="text-t-xs text-n-500">
                随评测模式显隐，两个模式都开时可只勾一层。
              </p>
              {batch.config.dimension_scoring && (
                <CheckRow
                  label="维度人工"
                  desc="在抽中的题上做维度打分"
                  checked={draft.dimensionManual}
                  disabled={saving}
                  onChange={(dimensionManual) =>
                    setDraft((prev) => ({ ...prev, dimensionManual }))
                  }
                />
              )}
              {batch.config.pairwise && (
                <CheckRow
                  label="对比人工"
                  desc="做 pairwise 对比"
                  checked={draft.pairwiseManual}
                  disabled={saving}
                  onChange={(pairwiseManual) =>
                    setDraft((prev) => ({ ...prev, pairwiseManual }))
                  }
                />
              )}
              {manualMissing && (
                <p className="text-t-xs text-bad-ink">
                  开了人工通道，至少勾选一种人工活动（维度或对比）
                </p>
              )}
              <p className="text-t-xs text-n-500">
                改范围会重新生成人工样本；已打分保留；新条目需补打。
              </p>
            </div>
          )}
          {!anyIntervention && (
            <p className="text-t-sm text-text-2">
              不开人工介入时，judge 跑完直接出报告。
            </p>
          )}
          {saveError !== "" && (
            <p role="alert" className="text-t-sm text-bad-ink">
              {saveError}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="default"
            disabled={invalid || saving}
            onClick={() => void save()}
          >
            保存
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 通道行（稿：开关行首，标题同行，描述缩进跟随）。 */
function ChannelRow({
  title,
  desc,
  checked,
  disabled,
  onCheckedChange,
  inline,
}: {
  title: string;
  desc: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** 题数内联区（随开关展开；缺省＝不展开）。 */
  inline?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-t-sm font-medium text-text-1">{title}</span>
          {inline ?? null}
        </span>
        <span className="text-t-xs text-n-500">{desc}</span>
      </div>
    </div>
  );
}

/** 题数行（稿：输入框与通道标签左缘对齐内联，提示跟随右侧/换行）。 */
function CountInline({
  id,
  label,
  value,
  hint,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  hint: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Input
        id={id}
        aria-label={label}
        type="number"
        min="1"
        step="1"
        inputMode="numeric"
        className={cn("w-20", invalid && "border-bad-bd")}
        value={value}
        placeholder="0"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <span className="text-t-sm text-n-500">题</span>
      <span id={`${id}-hint`} className="text-t-xs text-n-500">
        {invalid ? "题数须为 ≥1 的整数，不超素材总数" : hint}
      </span>
    </span>
  );
}

/** 人工活动勾选（稿：说明内联在标签右侧、深色正文）。 */
function CheckRow({
  label,
  desc,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        className="cb size-4 shrink-0"
        checked={checked}
        disabled={disabled}
        onChange={() => onChange(!checked)}
      />
      <span className="text-t-sm text-text-2">{label}</span>
      <span className="text-t-sm text-n-500">{desc}</span>
    </label>
  );
}
