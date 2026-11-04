/**
 * 评测页顶栏（12 页稿 Topbar）：左段＝打分批次选择＋人工设置图标
 * （UserRoundCog，槽位对应打标页「新建批次」）；右段＝活动滑块（四页签恒在、
 * 文字右侧内嵌 16px 进度环）＋行尾运行钮（开始评分／停止／查看报告——随
 * 页面状态换装，环随活动读数上色：满绿、进行蓝弧、未开灰）。
 */
import { CircleStopIcon, UserRoundCogIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Button } from "../../../components/ui/button";
import { Tip } from "../../../components/ui/tooltip";
import { cn } from "../../../lib/utils";
import {
  ACTIVITIES,
  type ActivityKey,
  type ActivityProgress,
  type EvalPageState,
} from "./activity-model";

/** 16px 进度环（viewBox 16）：满＝ok 实环、进行＝primary 弧、零＝灰描边。 */
function Ring({ done, total }: ActivityProgress) {
  const ratio = total > 0 ? Math.min(done / total, 1) : 0;
  const circumference = 2 * Math.PI * 6;
  const tone =
    total === 0 ? "text-n-400" : ratio >= 1 ? "text-ok-ink" : "text-info-ink";
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true" role="img">
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-n-200"
        opacity={total === 0 ? 1 : 0.4}
      />
      {total > 0 && (
        <circle
          cx="8"
          cy="8"
          r="6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`}
          transform="rotate(-90 8 8)"
          className={tone}
        />
      )}
    </svg>
  );
}

interface Props {
  /** 左段：批次选择器（调用方整件传入）。 */
  selector: ReactElement;
  progress: Record<ActivityKey, ActivityProgress>;
  /** 各页签可点性（视图未建成／活动未开时不可点）。 */
  tabEnabled: (key: ActivityKey) => boolean;
  activeView: ActivityKey | null;
  onTabSelect: (key: ActivityKey | null) => void;
  pageState: EvalPageState;
  /** 人工设置入口（人工范围弹窗）。 */
  onOpenHuman: () => void;
  onStart: () => void;
  onStop: () => void;
  onOpenReport: () => void;
  busy: boolean;
}

export function EvalTopbar({
  selector,
  progress,
  tabEnabled,
  activeView,
  onTabSelect,
  pageState,
  onOpenHuman,
  onStart,
  onStop,
  onOpenReport,
  busy,
}: Props) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-3 px-6 pt-4 pb-2">
      {selector}
      <Tip label="设置人工介入">
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="设置人工介入"
          disabled={busy || pageState === "empty"}
          onClick={onOpenHuman}
        >
          <UserRoundCogIcon />
        </Button>
      </Tip>
      <span className="flex-1" />
      <div
        role="tablist"
        aria-label="评测活动"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-muted p-0.5"
      >
        {ACTIVITIES.map((activity) => {
          const active = activeView === activity.key;
          return (
            <button
              key={activity.key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={!tabEnabled(activity.key)}
              title={`${activity.label} ${progress[activity.key].done}/${progress[activity.key].total}`}
              className={cn(
                "flex h-(--h-sm) items-center gap-1.5 rounded-md px-3 text-t-sm disabled:cursor-not-allowed disabled:text-n-400",
                active
                  ? "bg-card font-medium text-text-1 shadow-(--sh-1)"
                  : "text-text-3",
              )}
              onClick={() => onTabSelect(active ? null : activity.key)}
            >
              {activity.label}
              <Ring {...progress[activity.key]} />
            </button>
          );
        })}
      </div>
      {pageState === "running" ? (
        <Button variant="secondary" size="lg" disabled={busy} onClick={onStop}>
          <CircleStopIcon />
          停止
        </Button>
      ) : (
        <Button
          variant="default"
          size="lg"
          disabled={busy || pageState === "empty"}
          onClick={onStart}
        >
          开始评分
        </Button>
      )}
      {pageState === "completed" && (
        <Button variant="secondary" size="lg" onClick={onOpenReport}>
          查看报告
        </Button>
      )}
    </header>
  );
}
