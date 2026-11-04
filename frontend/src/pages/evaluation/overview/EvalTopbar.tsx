/**
 * 评测页顶栏（12 页稿 Topbar）：左段＝打分批次选择（触发件带状态点）＋人工
 * 设置图标（UserRoundCog，槽位对应打标页「新建批次」）；中段＝活动滑块（四
 * 页签恒在、文字右侧内嵌 16px 进度环——judge 系绿、人工系蓝、未开灰）；右段＝
 * 运行钮（开始评分／停止／查看报告——随页面状态换装；条目视图态收起开始/报告
 * 钮、停止保留——运行安全口，稿上无此钮的偏差走查再裁）。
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

/** 16px 进度环（viewBox 16）：judge 系＝ok、人工系＝primary、零＝灰描边。 */
function Ring({
  done,
  total,
  family,
}: ActivityProgress & { family: "judge" | "human" }) {
  const ratio = total > 0 ? Math.min(done / total, 1) : 0;
  const circumference = 2 * Math.PI * 6;
  const tone =
    total === 0 ? "text-n-400" : family === "judge" ? "text-ok-ink" : "text-primary";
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
  // 条目视图态收起开始/报告钮（稿：画布视图右段只有滑块）；停止保留（安全口）。
  const inCanvasView = activeView !== null;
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
          const family = activity.key.startsWith("judge") ? "judge" : "human";
          return (
            <button
              key={activity.key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={!tabEnabled(activity.key)}
              title={`${activity.label} ${progress[activity.key].done}/${progress[activity.key].total}`}
              className={cn(
                "flex h-(--h-sm) items-center gap-1.5 rounded-md border border-transparent px-3 text-t-sm disabled:cursor-not-allowed disabled:text-n-400",
                active
                  ? "border-primary/30 bg-card font-medium text-primary shadow-(--sh-1)"
                  : "text-text-3",
              )}
              onClick={() => onTabSelect(active ? null : activity.key)}
            >
              {activity.label}
              <Ring {...progress[activity.key]} family={family} />
            </button>
          );
        })}
      </div>
      <span className="flex-1" />
      {pageState === "running" ? (
        <Button variant="secondary" size="lg" disabled={busy} onClick={onStop}>
          <CircleStopIcon />
          停止
        </Button>
      ) : (
        !inCanvasView && (
          <Button
            variant="default"
            size="lg"
            disabled={busy || pageState === "empty"}
            onClick={onStart}
          >
            开始评分
          </Button>
        )
      )}
      {pageState === "completed" && !inCanvasView && (
        <Button variant="outline" size="lg" onClick={onOpenReport}>
          查看报告
        </Button>
      )}
    </header>
  );
}
