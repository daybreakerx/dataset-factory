/**
 * 评分维度与 Schema 卡（13 页稿卡 4）：维度声明列表（名称＋刻度＋预设章＋叉号钮）
 * ＋尾部虚线「＋新增维度」＋Schema 预览（只读代码块，随维度现拼）。
 * 预设维度名只读（要改就走「另立新维度」——维度清单本就是运行时配置）；
 * 自建维度行内编辑名称与刻度。
 */
import { PlusIcon, XIcon } from "lucide-react";
import { CfgPopSelect } from "../../../components/cfg-pop";
import { cn } from "../../../lib/utils";
import {
  type EvalDimensionPayload,
  PRESET_DIMENSIONS,
  schemaPreviewOf,
} from "./eval-config-form";

interface Props {
  dimensions: EvalDimensionPayload[];
  inert: boolean;
  onChange: (dimensions: EvalDimensionPayload[]) => void;
}

function isPreset(dimension: EvalDimensionPayload): boolean {
  return PRESET_DIMENSIONS.some(
    (preset) => preset.name === dimension.name && preset.kind === dimension.kind,
  );
}

function kindLabel(kind: EvalDimensionPayload["kind"]): string {
  return kind === "binary" ? "有 / 无" : "1 – 5 档";
}

export function DimensionsCard({ dimensions, inert, onChange }: Props) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <h2 className="mb-4 text-t-md font-medium text-text-1">评分维度与 Schema</h2>
      <ul className="flex flex-col gap-2">
        {dimensions.map((dimension, index) => {
          const preset = isPreset(dimension);
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: 维度行可增删、名称可重（自建同名维度合法），行位即身份
              key={`${dimension.name}-${index}`}
              className="flex min-w-0 items-center gap-3"
              data-testid={`eval-dimension-${index}`}
            >
              {preset ? (
                <span className="min-w-0 flex-1 truncate text-t-sm text-text-2">
                  {dimension.name}
                </span>
              ) : (
                <input
                  type="text"
                  className="h-(--h-md) min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-t-sm text-text-2"
                  value={dimension.name}
                  placeholder="维度名（如 构图准确性）"
                  disabled={inert}
                  onChange={(event) => {
                    const next = [...dimensions];
                    next[index] = { ...dimension, name: event.currentTarget.value };
                    onChange(next);
                  }}
                />
              )}
              {preset ? (
                <span className="shrink-0 text-t-sm text-n-500">
                  {kindLabel(dimension.kind)}
                </span>
              ) : (
                <span className="w-[220px] shrink-0">
                  <CfgPopSelect
                    ariaLabel={`维度 ${dimension.name || index + 1} 的刻度`}
                    head={null}
                    emptyText="（无选项）"
                    value={dimension.kind}
                    inert={inert}
                    onSelect={(value) => {
                      const next = [...dimensions];
                      next[index] = {
                        ...dimension,
                        kind: value === "binary" ? "binary" : "score5",
                      };
                      onChange(next);
                    }}
                    options={[
                      { value: "score5", name: "1 – 5 档" },
                      { value: "binary", name: "有 / 无" },
                    ]}
                  />
                </span>
              )}
              {preset && (
                <span className="shrink-0 rounded-full bg-ok-bg px-2 py-0.5 text-t-xs font-medium text-ok-ink">
                  预设
                </span>
              )}
              <button
                type="button"
                className="flex h-(--h-sm) w-(--h-sm) shrink-0 items-center justify-center rounded-sm text-text-3 hover:bg-accent hover:text-text-1 disabled:pointer-events-none"
                aria-label={`删除维度 ${dimension.name}`}
                disabled={inert}
                onClick={() => onChange(dimensions.filter((_, i) => i !== index))}
              >
                <XIcon className="size-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="mt-2 flex items-center gap-2 self-start rounded-md border border-dashed border-n-400 px-3 py-1.5 text-t-sm text-text-3 hover:bg-accent hover:text-text-1 disabled:pointer-events-none"
        disabled={inert}
        onClick={() => onChange([...dimensions, { name: "", kind: "score5" }])}
      >
        <PlusIcon className="size-4" />
        新增维度
      </button>
      <div className="mt-6 flex flex-col gap-2">
        <span className="text-t-md font-medium text-text-1">
          Schema 预览（自动派生）
        </span>
        <pre
          className={cn(
            "overflow-x-auto rounded-md bg-muted p-4 text-t-sm leading-(--lh-loose) text-text-2",
            dimensions.length === 0 && "text-n-400",
          )}
        >
          {dimensions.length === 0 ? "（还没有维度）" : schemaPreviewOf(dimensions)}
        </pre>
      </div>
    </section>
  );
}
