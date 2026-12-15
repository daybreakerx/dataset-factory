/**
 * 评测运行与实时汇总标签页：启动/强制重跑/停止 AI 评测、按来源清空结果与候选聚合指标表。
 */

import type { ReactElement } from "react";
import type { EvalRunStatusView, EvalSummaryView } from "../../api";
import { Button } from "../../components/ui/button";

const STATUS_LABEL: Record<EvalRunStatusView["status"], string> = {
  idle: "未运行",
  running: "评测运行中",
  completed: "已完成",
  interrupted: "已中断",
  failed: "运行失败",
};

function formatScore(value: number | null | undefined): string {
  return value == null ? "—" : value.toFixed(2);
}

function formatRate(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

export interface EvalSummaryTabProps {
  run: EvalRunStatusView;
  summary: EvalSummaryView | null;
  busy: boolean;
  onStart: (force: boolean) => Promise<void>;
  onStop: () => Promise<void>;
  onClear: (source: "ai" | "human" | "all") => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function EvalSummaryTab({
  run,
  summary,
  busy,
  onStart,
  onStop,
  onClear,
  onRefresh,
}: EvalSummaryTabProps): ReactElement {
  const isRunning = run.status === "running";
  const candidates = summary?.candidate_summaries ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-t-md font-medium text-text-1">
                {STATUS_LABEL[run.status]}
              </span>
              <span className="text-t-sm text-text-3">
                进度 {run.done}/{run.total}
                {run.failed > 0 ? ` · 失败 ${run.failed}` : ""}
              </span>
            </div>
            {run.error ? (
              <p className="mt-1 text-t-sm text-bad-ink">{run.error}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRunning ? (
              <Button
                type="button"
                variant="danger-text"
                disabled={busy}
                onClick={() => void onStop()}
              >
                停止评测
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void onStart(false)}
                >
                  启动 AI 评测
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void onStart(true)}
                >
                  强制重跑
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void onRefresh()}
            >
              刷新汇总
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-t-md font-medium text-text-1">实时候选汇总</h3>
            <p className="mt-0.5 text-t-sm text-text-3">
              零快照实时聚合；AI 与人工指标严格分离，综合均分仅聚合 1–5 分制维度。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || isRunning}
              onClick={() => void onClear("ai")}
            >
              清空 AI 结果
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || isRunning}
              onClick={() => void onClear("human")}
            >
              清空人工结果
            </Button>
            <Button
              type="button"
              variant="danger-text"
              size="sm"
              disabled={busy || isRunning}
              onClick={() => void onClear("all")}
            >
              清空全部
            </Button>
          </div>
        </div>

        {candidates.length === 0 ? (
          <p className="mt-4 text-t-sm text-text-3">
            尚未配置候选批次，请先在「配置」页选择候选批次。
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-t-sm">
              <thead>
                <tr className="border-b border-border text-text-3">
                  <th className="py-2 pr-4 font-medium">候选批次</th>
                  <th className="py-2 pr-4 font-medium">AI 综合均分</th>
                  <th className="py-2 pr-4 font-medium">AI 胜率 (胜/负/平)</th>
                  <th className="py-2 pr-4 font-medium">AI 已评</th>
                  <th className="py-2 pr-4 font-medium">人工综合均分</th>
                  <th className="py-2 pr-4 font-medium">人工胜率 (胜/负/平)</th>
                  <th className="py-2 font-medium">人工已评</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((row) => (
                  <tr
                    key={row.batch_seq}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="py-2.5 pr-4 font-medium text-text-1">
                      s{row.batch_seq} · {row.batch_name}
                    </td>
                    <td className="py-2.5 pr-4 text-text-1">
                      {formatScore(row.ai_overall_avg)}
                    </td>
                    <td className="py-2.5 pr-4 text-text-2">
                      {formatRate(row.ai_win_rate)} ({row.ai_wins}/{row.ai_losses}/
                      {row.ai_ties})
                    </td>
                    <td className="py-2.5 pr-4 text-text-2">
                      {row.ai_scored_items}/{row.total_items}
                    </td>
                    <td className="py-2.5 pr-4 text-text-1">
                      {formatScore(row.human_overall_avg)}
                    </td>
                    <td className="py-2.5 pr-4 text-text-2">
                      {formatRate(row.human_win_rate)} ({row.human_wins}/
                      {row.human_losses}/{row.human_ties})
                    </td>
                    <td className="py-2.5 text-text-2">
                      {row.human_scored_items}/{row.total_items}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
