/**
 * 评测页（极简三标签版）：工作目录直挂 .dsf/eval/，零独立批次、零快照。
 *
 * 保留与左侧栏工作目录子列表（onSidebarSublist）的联动；页面级轮询 GET /run，
 * 运行结束后自动刷新实时汇总。
 */

import type { ReactElement } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type EvalConfigPayload,
  type EvalRunStatusView,
  type EvalSummaryView,
  type ManualScoreRequest,
} from "../../api";
import { Button } from "../../components/ui/button";
import { reportError } from "../../lib/feedback";
import type { SidebarSublistPublisher } from "../../lib/sidebar-sublist";
import { toast } from "../../lib/toast";
import {
  EVAL_WORKDIR_KEY,
  readStoredString,
  writeStoredJson,
} from "../../lib/ui-storage";
import { EvalConfigTab } from "./EvalConfigTab";
import { EvalManualTab } from "./EvalManualTab";
import { EvalSummaryTab } from "./EvalSummaryTab";

type WorkdirEntry = Awaited<ReturnType<typeof api.listWorkdirs>>[number];
type BatchSummary = Awaited<ReturnType<typeof api.listBatches>>[number];
type StrategySummary = Awaited<ReturnType<typeof api.listStrategies>>[number];

type EvalTab = "config" | "summary" | "manual";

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
};

const POLL_INTERVAL_MS = 1500;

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
  const [tab, setTab] = useState<EvalTab>("summary");

  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [strategies, setStrategies] = useState<StrategySummary[]>([]);
  const [config, setConfig] = useState<EvalConfigPayload>(EMPTY_CONFIG);
  const [run, setRun] = useState<EvalRunStatusView>(IDLE_RUN);
  const [summary, setSummary] = useState<EvalSummaryView | null>(null);
  const [busy, setBusy] = useState(false);

  const prevStatusRef = useRef<EvalRunStatusView["status"]>("idle");
  const loadSeqRef = useRef(0);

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

  useEffect(() => {
    if (!selectedWid) return;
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
        if (cancelled) return;
        setRun(next);
        if (prevStatusRef.current === "running" && next.status !== "running") {
          prevStatusRef.current = next.status;
          const nextSummary = await api.getEvalSummary(wid);
          if (cancelled) return;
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

  const handleSaveConfig = async (next: EvalConfigPayload) => {
    if (!selectedWid) return;
    setBusy(true);
    try {
      const saved = await api.saveEvalConfig(selectedWid, next);
      setConfig(saved);
      const nextSummary = await api.getEvalSummary(selectedWid);
      setSummary(nextSummary);
      toast("评测配置已保存");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleStartRun = async (force: boolean) => {
    if (!selectedWid) return;
    setBusy(true);
    try {
      const next = await api.startEvalRun(selectedWid, { force });
      setRun(next);
      prevStatusRef.current = next.status;
      if (next.status !== "running") {
        const nextSummary = await api.getEvalSummary(selectedWid);
        setSummary(nextSummary);
      }
      toast("AI 评测已启动");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleStopRun = async () => {
    if (!selectedWid) return;
    setBusy(true);
    try {
      const next = await api.stopEvalRun(selectedWid);
      setRun(next);
      toast("已发送停止信号");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleClearResults = async (source: "ai" | "human" | "all") => {
    if (!selectedWid) return;
    setBusy(true);
    try {
      const res = await api.clearEvalResults(selectedWid, source);
      const nextSummary = await api.getEvalSummary(selectedWid);
      setSummary(nextSummary);
      setRun(nextSummary.run);
      prevStatusRef.current = nextSummary.run.status;
      toast(`已清空 ${res.removed} 条评测记录`);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitManualScore = async (payload: ManualScoreRequest) => {
    if (!selectedWid) return;
    setBusy(true);
    try {
      await api.putManualScore(selectedWid, payload);
      const nextSummary = await api.getEvalSummary(selectedWid);
      setSummary(nextSummary);
      toast("人工打分已保存");
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const selectedWorkdir = workdirs.find((w) => w.id === selectedWid) ?? null;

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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-3">
        <div>
          <h2 className="text-t-lg font-medium text-text-1">
            {selectedWorkdir.title} · 评测
          </h2>
          <p className="text-t-xs text-text-3">{selectedWorkdir.path}</p>
        </div>

        <nav className="flex items-center gap-1" aria-label="评测视图切换">
          {(
            [
              ["config", "配置"],
              ["summary", "运行与汇总"],
              ["manual", "人工质检"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={tab === key ? "default" : "ghost"}
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
        </nav>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        {tab === "config" ? (
          <EvalConfigTab
            config={config}
            batches={batches}
            strategies={strategies}
            disabled={run.status === "running"}
            saving={busy}
            onSave={handleSaveConfig}
          />
        ) : null}

        {tab === "summary" ? (
          <EvalSummaryTab
            run={run}
            summary={summary}
            busy={busy}
            onStart={handleStartRun}
            onStop={handleStopRun}
            onClear={handleClearResults}
            onRefresh={() => loadEvalData(selectedWorkdir.id)}
          />
        ) : null}

        {tab === "manual" ? (
          <EvalManualTab
            config={config}
            items={summary?.items ?? []}
            saving={busy}
            onSubmitScore={handleSubmitManualScore}
          />
        ) : null}
      </main>
    </div>
  );
}
