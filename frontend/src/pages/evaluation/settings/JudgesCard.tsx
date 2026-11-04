/**
 * 裁判配置卡（13 页稿卡 3）：多裁判成员组 ×N——每组一条裁判策略下拉＋
 * 策略组成三行（端点配置／judge 提示词／评判技能）。首组不可删；非首组带删除钮；
 * 组序号只在多组时出现。裁判策略＝策略库条目（复用策略体系，不新建资产类型）。
 */
import { PlusIcon, TrashIcon } from "lucide-react";
import type { components } from "../../../api-types.gen";
import { CfgPopSelect } from "../../../components/cfg-pop";
import { Button } from "../../../components/ui/button";
import { Tip } from "../../../components/ui/tooltip";
import { cn } from "../../../lib/utils";

type StrategyView = components["schemas"]["StrategyView"];

interface Props {
  strategies: StrategyView[];
  /** 各组的裁判策略 ID（""＝该组还没选）；数组长度＝组数。 */
  judges: string[];
  inert: boolean;
  onChange: (judges: string[]) => void;
}

/** 策略组成行：76px 标签列＋值（引用缺失时以库快照兜底、降色提示）。 */
function ComposeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <span className="w-[76px] shrink-0 text-t-sm text-n-500">{label}</span>
      <span
        className="min-w-0 flex-1 truncate text-t-sm text-text-2"
        title={value === "" ? undefined : value}
      >
        {value === "" ? "—" : value}
      </span>
    </div>
  );
}

export function JudgesCard({ strategies, judges, inert, onChange }: Props) {
  const byId = new Map(strategies.map((strategy) => [strategy.id, strategy]));

  function update(index: number, id: string): void {
    const next = [...judges];
    next[index] = id;
    onChange(next);
  }

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-(--sh-1)">
      <div className="flex items-center gap-3">
        <h2 className="text-t-md font-medium text-text-1">裁判配置</h2>
        <span className="min-w-0 flex-1" />
        <Tip label="添加裁判">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="添加裁判"
            disabled={inert}
            onClick={() => onChange([...judges, ""])}
          >
            <PlusIcon />
          </Button>
        </Tip>
      </div>
      <div className="mt-4 flex flex-col gap-6">
        {judges.map((judge, index) => {
          const strategy = judge === "" ? null : (byId.get(judge) ?? null);
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: 裁判组是位置性槽位（可增删、不排序），组序号即身份
              key={index}
              className="flex flex-col gap-3 rounded-lg border border-border bg-n-25 p-4"
              data-testid={`eval-judge-${index}`}
            >
              <div className="flex items-center gap-2">
                <span className="text-t-md font-medium text-text-1">
                  {judges.length > 1 ? `裁判策略 ${index + 1}` : "裁判策略"}
                </span>
                {index > 0 && (
                  <Tip label="删除该裁判">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-text-3 hover:text-bad-ink"
                      aria-label={`删除裁判策略 ${index + 1}`}
                      disabled={inert}
                      onClick={() => onChange(judges.filter((_, i) => i !== index))}
                    >
                      <TrashIcon />
                    </Button>
                  </Tip>
                )}
              </div>
              <CfgPopSelect
                ariaLabel={judges.length > 1 ? `裁判策略 ${index + 1}` : "裁判策略"}
                head={null}
                value={judge}
                inert={inert}
                onSelect={(value) => update(index, value)}
                options={strategies.map((strategy) => ({
                  value: strategy.id,
                  name: strategy.name,
                  desc: [
                    strategy.endpoint_name,
                    strategy.prompt_name,
                    `Skill ${strategy.skill_ids.length}`,
                  ].join(" ｜ "),
                  bad: !strategy.available,
                  badge: strategy.available ? undefined : "引用缺失",
                  disabled: !strategy.available,
                }))}
                emptyText="策略库里还没有策略"
              />
              <div
                className={cn("flex flex-col gap-2", strategy === null && "opacity-60")}
              >
                <ComposeRow label="端点配置" value={strategy?.endpoint_name ?? ""} />
                <ComposeRow label="judge 提示词" value={strategy?.prompt_name ?? ""} />
                <ComposeRow
                  label="评判技能"
                  value={(strategy?.skill_names ?? []).join("、")}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
