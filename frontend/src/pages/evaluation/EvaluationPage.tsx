/**
 * 质检与评测工作台主壳层：工作目录直挂 .dsf/eval/，统一紧凑顶栏、配置弹窗、
 * 运行态轮询、二次确认清空弹窗与大图预览，驱动「汇总概览」与「逐条质检」双视图。
 */

import {
  PlayIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  SquareIcon,
} from "lucide-react";
import type { ReactElement } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type EvalConfigPayload,
  type EvalRunStatusView,
  type EvalSummaryView,
  type ManualScoreRequest,
} from "../../api";
import { DialogShell } from "../../components/dialog-shell";
import {
  MediaLightbox,
  type MediaPreviewTarget,
} from "../../components/media-lightbox";
import { Button } from "../../components/ui/button";
import { Tip } from "../../components/ui/tooltip";
import { reportError } from "../../lib/feedback";
import type { SidebarSublistPublisher } from "../../lib/sidebar-sublist";
import { toast } from "../../lib/toast";
import {
  EVAL_WORKDIR_KEY,
  readStoredString,
  writeStoredJson,
} from "../../lib/ui-storage";
import { cn } from "../../lib/utils";
import { EvalConfigDialog } from "./EvalConfigDialog";
import { EvalInspectView } from "./EvalInspectView";
import { EvalOverviewView } from "./EvalOverviewView";
import {
  type BatchSummary,
  buildConfigSummary,
  type ClearSource,
  type EvalView,
  getStartAiRunDisabledReason,
  hasAnyAiResults,
  RUN_STATUS_LABEL,
  type StrategySummary,
  type WorkdirEntry,
} from "./eval-helpers";

const IDLE_RUN: EvalRunStatusView = {
  status: "idle",
  total: 0,
  done: 0,
  failed: 0,
  started_at: null,
  finished_at: null,
  error: null,
};

const EMPTY_CONFIG: EvalConfigPayload = {
  candidates: [],
  judge_strategy_id: null,
  mode: "dimension",
  dimensions: [],
  low_score_threshold: 3.5,
};

const POLL_INTERVAL_MS = 1500;

const CLEAR_DIALOG_META: Record<
  ClearSource,
  { title: string; description: string; confirmLabel: string }
> = {
  ai: {
    title: "清空 AI 评测结果？",
    description:
      "将删除当前工作目录的全部 AI 维度打分、AI 两两对比记录与运行进度；人工质检记录和评测配置会保留。",
    confirmLabel: "确认清空 AI",
  },
  human: {
    title: "清空人工质检结果？",
    description:
      "将删除当前工作目录的全部人工维度打分与人工两两对比记录；AI 评测结果和评测配置会保留。",
    confirmLabel: "确认清空人工",
  },
  all: {
    title: "清空全部评测结果？",
    description:
      "将删除当前工作目录的全部 AI 与人工评测记录并重置运行状态；评测配置与打标批次产物不受影响。",
    confirmLabel: "确认清空全部",
  },
};

export function EvaluationPage({
  onSidebarSublist,
}: {
  /** 左侧栏下半区上下文子列表发布器。 */
  onSidebarSublist?: SidebarSublistPublisher;
} = {}): ReactElement {
  const [workdirs, setWorkdirs] = useState<WorkdirEntry[]>([]);
  const [selectedWid, setSelectedWid] = useState<string | null>(() =>
    readStoredString(EVAL_WORKDIR_KEY),
  );
  const [loadingWorkdirs, setLoadingWorkdirs] = useState(true);
  const [view, setView] = useState<EvalView>("overview");
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);

  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [strategies, setStrategies] = useState<StrategySummary[]>([]);
  const [config, setConfig] = useState<EvalConfigPayload>(EMPTY_CONFIG);
  const [run, setRun] = useState<EvalRunStatusView>(IDLE_RUN);
  const [summary, setSummary] = useState<EvalSummaryView | null>(null);
  const [busy, setBusy] = useState(false);

  const [configOpen, setConfigOpen] = useState(false);
  const [clearTarget, setClearTarget] = useState<ClearSource | null>(null);
  const [lightboxTarget, setLightboxTarget] = useState<MediaPreviewTarget | null>(null);

  const prevStatusRef = useRef<EvalRunStatusView["status"]>("idle");
  const loadSeqRef = useRef(0);
  const selectedWidRef = useRef<string | null>(selectedWid);
  selectedWidRef.current = selectedWid;

  const loadWorkdirs = useCallback(async () => {
    setLoadingWorkdirs(true);
    try {
      const [wdList, strategyList] = await Promise.all([
        api.listWorkdirs(),
        api.listStrategies(),
      ]);
      setWorkdirs(wdList);
      setStrategies(strategyList);
      setSelectedWid((prev) => {
        if (prev && wdList.some((w) => w.id === prev)) return prev;
        return wdList[0]?.id ?? null;
      });
    } catch (err) {
      reportError(err);
    } finally {
      setLoadingWorkdirs(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkdirs();
  }, [loadWorkdirs]);

  useEffect(() => {
    if (selectedWid) {
      writeStoredJson(EVAL_WORKDIR_KEY, selectedWid);
    }
  }, [selectedWid]);

  useEffect(() => {
    if (!onSidebarSublist) return;
    onSidebarSublist({
      title: "工作目录",
      emptyText: "暂无工作目录",
      items: workdirs.map((wd) => ({
        id: wd.id,
        label: wd.title,
        subtitle: wd.path,
        active: wd.id === selectedWid,
        onSelect: () => setSelectedWid(wd.id),
      })),
    });
    return () => onSidebarSublist(null);
  }, [onSidebarSublist, workdirs, selectedWid]);

  const loadEvalData = useCallback(async (wid: string) => {
    const seq = ++loadSeqRef.current;
    try {
      const [batchList, cfg, runStatus, sum] = await Promise.all([
        api.listBatches(wid),
        api.getEvalConfig(wid),
        api.getEvalRun(wid),
        api.getEvalSummary(wid),
      ]);
      if (seq !== loadSeqRef.current) return;
      setBatches(batchList);
      setConfig(cfg);
      setRun(runStatus);
      setSummary(sum);
      prevStatusRef.current = runStatus.status;
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      reportError(err);
    }
  }, []);

  // 切换工作目录时重置弹层与上下文状态，并取消过期请求
  useEffect(() => {
    if (!selectedWid) return;
    setBatches([]);
    setConfig(EMPTY_CONFIG);
    setRun(IDLE_RUN);
    prevStatusRef.current = "idle";
    setSummary(null);
    setSelectedItemKey(null);
    setConfigOpen(false);
    setClearTarget(null);
    setLightboxTarget(null);
    void loadEvalData(selectedWid);
  }, [selectedWid, loadEvalData]);

  // 页面级运行态轮询：仅在 running 期间拉 GET /run，退出 running 时自动刷新实时汇总
  useEffect(() => {
    if (!selectedWid || run.status !== "running") return;
    const wid = selectedWid;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await api.getEvalRun(wid);
        if (cancelled || selectedWidRef.current !== wid) return;
        setRun(next);
        if (prevStatusRef.current === "running" && next.status !== "running") {
          prevStatusRef.current = next.status;
          const nextSummary = await api.getEvalSummary(wid);
          if (cancelled || selectedWidRef.current !== wid) return;
          setSummary(nextSummary);
        }
      } catch {
        // 轮询瞬态失败静默跳过，下个周期继续
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedWid, run.status]);

  const handleSaveConfig = async (next: EvalConfigPayload): Promise<boolean> => {
    const wid = selectedWidRef.current;
    if (!wid) return false;
    setBusy(true);
    try {
      const saved = await api.saveEvalConfig(wid, next);
      if (selectedWidRef.current !== wid) return false;
      setConfig(saved);
      const nextSummary = await api.getEvalSummary(wid);
      if (selectedWidRef.current !== wid) return false;
      setSummary(nextSummary);
      toast("评测配置已保存");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleStartRun = async (force: boolean) => {
    const wid = selectedWidRef.current;
    if (!wid) return;
    setBusy(true);
    try {
      const next = await api.startEvalRun(wid, { force });
      if (selectedWidRef.current !== wid) return;
      setRun(next);
      prevStatusRef.current = next.status;
      if (next.status !== "running") {
        const nextSummary = await api.getEvalSummary(wid);
        if (selectedWidRef.current !== wid) return;
        setSummary(nextSummary);
      }
      toast(force ? "已启动强制重跑" : "AI 评测已启动");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleStopRun = async () => {
    const wid = selectedWidRef.current;
    if (!wid) return;
    setBusy(true);
    try {
      const next = await api.stopEvalRun(wid);
      if (selectedWidRef.current !== wid) return;
      setRun(next);
      toast("已发送停止信号");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmClear = async () => {
    const wid = selectedWidRef.current;
    const source = clearTarget;
    if (!wid || !source) return;
    setBusy(true);
    try {
      const res = await api.clearEvalResults(wid, source);
      if (selectedWidRef.current !== wid) return;
      const nextSummary = await api.getEvalSummary(wid);
      if (selectedWidRef.current !== wid) return;
      setSummary(nextSummary);
      setRun(nextSummary.run);
      prevStatusRef.current = nextSummary.run.status;
      setClearTarget(null);
      toast(`已清空 ${res.removed} 条评测记录`);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitManualScore = async (
    payload: ManualScoreRequest,
  ): Promise<boolean> => {
    const wid = selectedWidRef.current;
    if (!wid) return false;
    setBusy(true);
    try {
      await api.putManualScore(wid, payload);
      if (selectedWidRef.current !== wid) return false;
      const nextSummary = await api.getEvalSummary(wid);
      if (selectedWidRef.current !== wid) return false;
      setSummary(nextSummary);
      toast("人工打分已保存");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleJumpToInspect = (itemKey: string) => {
    setSelectedItemKey(itemKey);
    setView("inspect");
  };

  const selectedWorkdir = workdirs.find((w) => w.id === selectedWid) ?? null;
  const configSummary = useMemo(
    () => buildConfigSummary(config, strategies),
    [config, strategies],
  );
  const startDisabledReason = useMemo(
    () => getStartAiRunDisabledReason(config),
    [config],
  );
  const isRunning = run.status === "running";
  const showForceRerun = useMemo(
    () => !isRunning && hasAnyAiResults(summary, run),
    [isRunning, summary, run],
  );
  const runPercent =
    run.total > 0 ? Math.min(100, Math.round((run.done / run.total) * 100)) : 0;

  if (loadingWorkdirs) {
    return <div className="p-6 text-t-sm text-text-3">正在加载工作目录…</div>;
  }

  if (!selectedWorkdir) {
    return (
      <div className="p-6 text-t-sm text-text-3">
        暂无已登记的工作目录，请先在打标页登记工作目录。
      </div>
    );
  }

  const clearMeta = clearTarget ? CLEAR_DIALOG_META[clearTarget] : null;
  const anyOverlayOpen = configOpen || clearTarget !== null || lightboxTarget !== null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background lg:overflow-hidden">
      {/* 统一紧凑顶栏 */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-card px-5 py-2.5">
        {/* 左区：工作目录名 + 配置摘要胶囊 + 运行状态/进度 */}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h2 className="truncate text-t-lg font-medium text-text-1">
            {selectedWorkdir.title}
          </h2>

          {configSummary ? (
            <span className="inline-flex items-center rounded-full border border-border bg-n-50 px-2.5 py-0.5 text-t-xs text-text-2">
              {configSummary}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full border border-warn-bd bg-warn-bg px-2.5 py-0.5 text-t-xs font-medium text-warn-ink">
              未配置评测方案
            </span>
          )}

          {isRunning ? (
            <div className="inline-flex items-center gap-2 rounded-full border border-info-bd bg-info-bg px-2.5 py-0.5 text-t-xs text-info-ink">
              <span className="size-1.5 animate-pulse rounded-full bg-info-dot" />
              <span>
                评测中 {run.done}/{run.total}
              </span>
              <span className="h-1.5 w-14 overflow-hidden rounded-full bg-info-bd/60">
                <span
                  className="block h-full rounded-full bg-info-ink transition-[width] duration-300"
                  style={{ width: `${runPercent}%` }}
                />
              </span>
            </div>
          ) : run.status !== "idle" ? (
            <Tip label={run.error ?? ""}>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-t-xs font-medium",
                  run.status === "completed" && "border-ok-bd bg-ok-bg text-ok-ink",
                  run.status === "interrupted" &&
                    "border-warn-bd bg-warn-bg text-warn-ink",
                  run.status === "failed" && "border-bad-bd bg-bad-bg text-bad-ink",
                )}
              >
                {RUN_STATUS_LABEL[run.status]}
                {run.failed > 0 ? ` · 失败 ${run.failed}` : ""}
              </span>
            </Tip>
          ) : null}
        </div>

        {/* 右区：分段视图切换 + 评测配置 + 启动/停止 AI 评测 */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="评测视图切换"
            className="inline-flex items-center rounded-md border border-border bg-muted p-0.5"
          >
            {(
              [
                ["overview", "汇总概览"],
                ["inspect", "逐条质检"],
              ] as const
            ).map(([key, label]) => {
              const active = view === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(key)}
                  className={cn(
                    "h-(--h-sm) rounded px-3 text-t-sm font-medium transition-colors",
                    active
                      ? "bg-card text-text-1 shadow-xs"
                      : "text-text-3 hover:text-text-1",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="default"
            onClick={() => setConfigOpen(true)}
          >
            <SlidersHorizontalIcon aria-hidden="true" />
            评测配置
          </Button>

          {isRunning ? (
            <Button
              type="button"
              variant="danger-text"
              size="default"
              disabled={busy}
              onClick={() => void handleStopRun()}
            >
              <SquareIcon aria-hidden="true" />
              停止评测
            </Button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <Tip label={startDisabledReason ?? ""}>
                <Button
                  type="button"
                  size="default"
                  disabled={busy || startDisabledReason !== null}
                  onClick={() => void handleStartRun(false)}
                >
                  <PlayIcon aria-hidden="true" />
                  启动 AI 评测
                </Button>
              </Tip>
              {showForceRerun ? (
                <Tip
                  label={startDisabledReason ?? "忽略已有缓存，强制重跑全部 AI 评测"}
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="强制重跑"
                    disabled={busy || startDisabledReason !== null}
                    onClick={() => void handleStartRun(true)}
                  >
                    <RotateCcwIcon aria-hidden="true" />
                  </Button>
                </Tip>
              ) : null}
            </div>
          )}
        </div>
      </header>

      {/* 主内容区 */}
      <main
        className={cn(
          "min-h-0 flex-1",
          view === "overview"
            ? "overflow-y-auto p-6"
            : "overflow-y-auto lg:overflow-hidden",
        )}
      >
        {view === "overview" ? (
          <EvalOverviewView
            key={selectedWorkdir.id}
            wid={selectedWorkdir.id}
            config={config}
            run={run}
            summary={summary}
            busy={busy}
            onOpenConfig={() => setConfigOpen(true)}
            onSelectItem={handleJumpToInspect}
            onRequestClear={(source) => setClearTarget(source)}
            onRefresh={() => void loadEvalData(selectedWorkdir.id)}
          />
        ) : (
          <EvalInspectView
            key={selectedWorkdir.id}
            wid={selectedWorkdir.id}
            config={config}
            batches={batches}
            items={summary?.items ?? []}
            selectedItemKey={selectedItemKey}
            onSelectItemKey={setSelectedItemKey}
            saving={busy}
            shortcutsDisabled={anyOverlayOpen}
            onSubmitScore={handleSubmitManualScore}
            onOpenLightbox={setLightboxTarget}
            onOpenConfig={() => setConfigOpen(true)}
          />
        )}
      </main>

      {/* 评测配置弹窗 */}
      <EvalConfigDialog
        open={configOpen}
        onOpenChange={setConfigOpen}
        config={config}
        batches={batches}
        strategies={strategies}
        disabled={isRunning}
        saving={busy}
        onSave={handleSaveConfig}
      />

      {/* 清空评测结果二次确认弹窗 */}
      <DialogShell
        open={clearTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setClearTarget(null);
        }}
        title={clearMeta?.title}
        description={clearMeta?.description}
        hardWarn="高风险操作"
        note="此操作不可撤销"
        initialFocus="cancel"
        flight={busy}
        cancel={{
          label: "取消",
          onClick: () => setClearTarget(null),
        }}
        confirm={{
          label: clearMeta?.confirmLabel ?? "确认清空",
          variant: "danger-text",
          onClick: () => void handleConfirmClear(),
        }}
      />

      {/* 媒体全屏预览浮层 */}
      <MediaLightbox target={lightboxTarget} onClose={() => setLightboxTarget(null)} />
    </div>
  );
}
