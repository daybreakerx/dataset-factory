/**
 * 打分批次选择器（12 页稿顶栏左段）：下拉弹层按工作目录分组列出打分批次
 * （eN · 名称），工作目录行尾「＋」＝在该目录新建打分批次（进评测设置）。
 * 触发件显当前选择；与打标页批次选择器同族形态、独立实现（两域批次空间不同）。
 */
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Tip } from "../../../components/ui/tooltip";
import { cn } from "../../../lib/utils";
import type { EvalBatchSelection, WorkdirEvalBatches } from "./use-eval-workdirs";

interface Props {
  workdirs: readonly WorkdirEvalBatches[];
  value: EvalBatchSelection | null;
  loading: boolean;
  loadError: string | null;
  /** 触发件状态点颜色（页面级状态 tone；null＝无选择不出点）。 */
  statusClass?: string;
  onSelect: (value: EvalBatchSelection) => void;
  /** 在某工作目录新建打分批次（弹层内目录行尾 ＋）。 */
  onNew: (wid: string) => void;
  onOpen?: () => void;
}

export function EvalBatchSelector({
  workdirs,
  value,
  loading,
  loadError,
  statusClass,
  onSelect,
  onNew,
  onOpen,
}: Props) {
  const [open, setOpen] = useState(false);
  const selected =
    value === null
      ? null
      : (workdirs
          .find((entry) => entry.id === value.workdirId)
          ?.batches.find((batch) => batch.id === value.batchId) ?? null);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen?.();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="lg" className="max-w-[420px] min-w-0">
          <span className="min-w-0 truncate">
            {selected === null ? (
              "选择打分批次"
            ) : (
              <>
                {selected.name}
                <span className="ml-2 text-t-sm font-normal text-n-400">
                  {selected.id}
                </span>
              </>
            )}
          </span>
          {selected !== null && (
            <span
              role="img"
              aria-label="批次状态"
              className={cn(
                "size-2 shrink-0 rounded-full border-2 border-current bg-card",
                statusClass,
              )}
            />
          )}
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[360px]">
        {loading && <div className="px-3 py-2 text-t-sm text-n-500">正在读取…</div>}
        {!loading && loadError !== null && (
          <div className="px-3 py-2 text-t-sm text-bad-ink">工作目录读取失败</div>
        )}
        {!loading && loadError === null && workdirs.length === 0 && (
          <div className="px-3 py-2 text-t-sm text-n-500">
            还没有工作目录——先去打标页导入素材
          </div>
        )}
        {workdirs.map((entry) => (
          <div key={entry.id} className="border-b border-border last:border-b-0">
            <div className="flex items-center gap-2 px-3 py-1.5">
              <span
                className="min-w-0 flex-1 truncate text-t-sm text-n-500"
                title={entry.path ?? entry.title}
              >
                {entry.title}
              </span>
              <Tip label={`在 ${entry.title} 新建打分批次`}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`在 ${entry.title} 新建打分批次`}
                  onClick={() => {
                    setOpen(false);
                    onNew(entry.id);
                  }}
                >
                  <PlusIcon />
                </Button>
              </Tip>
            </div>
            {entry.error !== undefined && (
              <div className="px-3 py-1 text-t-xs text-bad-ink">
                打分批次读取失败：{entry.error}
              </div>
            )}
            {entry.batches.map((batch) => (
              <DropdownMenuItem
                key={batch.id}
                className={cn("gap-2", value?.batchId === batch.id && "bg-accent")}
                onSelect={() => {
                  onSelect({ workdirId: entry.id, batchId: batch.id });
                }}
              >
                <span className="min-w-0 flex-1 truncate text-t-sm text-text-2">
                  {batch.id} · {batch.name}
                </span>
              </DropdownMenuItem>
            ))}
            {entry.batches.length === 0 && entry.error === undefined && (
              <div className="px-3 py-1 text-t-xs text-n-400">还没有打分批次</div>
            )}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
