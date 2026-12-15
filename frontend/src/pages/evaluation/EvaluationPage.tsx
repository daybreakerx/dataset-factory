/**
 * 评测页（编排薄壳）：以工作目录为基本单位、打分批次（eN）为最小评测单位——
 * 对打标产物逐条打分（judge 自动、人工可选介入）、打完出报告的页面落点。
 *
 * 页内视图：概览（默认）／评测设置／四个活动视图（judge 维度、judge 对比、
 * 人工维度、人工对比——随对应阶段落成）。设置从主页面进出，不占主导航；
 * 视图切换页内自持（切页保活由壳层 Activity 承担）。
 */
import type { ReactElement } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import type { components } from "../../api-types.gen";
import { Button } from "../../components/ui/button";
import { reportError } from "../../lib/feedback";
import type { SidebarSublistPublisher } from "../../lib/sidebar-sublist";
import { toast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import {
  type ActivityKey,
  activityProgress,
  humanQueueOf,
  pageStateOf,
  STATE_BADGE,
} from "./overview/activity-model";
import { EvalBatchSelector } from "./overview/EvalBatchSelector";
import { EvalOverviewPanel } from "./overview/EvalOverviewPanel";
import { EvalTopbar } from "./overview/EvalTopbar";
import { HumanDimensionView } from "./overview/human/HumanDimensionView";
import { HumanPairView } from "./overview/human/HumanPairView";
import { HumanRangeDialog } from "./overview/human/HumanRangeDialog";
import { JudgeItemsView } from "./overview/judge/JudgeItemsView";
import { useEvalOverviewData } from "./overview/use-eval-overview";
import { useEvalRunWatch } from "./overview/use-eval-run";
import { useEvalWorkdirs } from "./overview/use-eval-workdirs";
import { EvalReportView } from "./report/EvalReportView";
import { EvalSettings } from "./settings/EvalSettings";

/** 页内顶层视图。 */
type EvalView = "overview" | "settings" | "report" | ActivityKey;

/** 评测设置的目标：目录＋编辑对象（null＝新建）。 */
interface SettingsTarget {
  wid: string;
  batchId: string | null;
}

export function EvaluationPage({
  onSidebarSublist,
}: {
  /** 左侧栏下半区上下文子列表发布器。 */
  onSidebarSublist?: SidebarSublistPublisher;
} = {}): ReactElement {
  const [view, setView] = useState<EvalView>("overview");
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [reportCount, setReportCount] = useState(0);
  const [reports, setReports] = useState<
    components["schemas"]["EvalReportSummaryView"][]
  >([]);
  const [reportsCheckedFor, setReportsCheckedFor] = useState<string | null>(null);
  const [humanDialogOpen, setHumanDialogOpen] = useState(false);
  // judge 两路的 SSE 逐事件计数（活动滑块分子；重订阅会清零、终态刷新兜底）。
  const [judgeDone, setJudgeDone] = useState({ dim: 0, pair: 0 });
  // judge 逐条完成集（SSE 会话内累计；条目行活动方块的 judge 位——条目级评分
  // 端点未设（走查项），跨会话拿不到，方块按「未开始」空心降级）。
  const [judgeDoneItems, setJudgeDoneItems] = useState<{
    dim: Set<string>;
    pair: Set<string>;
  }>({ dim: new Set(), pair: new Set() });
  const [dataRevision, setDataRevision] = useState(0);

  const {
    workdirs,
    selection,
    setSelection,
    loading,
    loadError,
    reload,
    selectedBatch,
  } = useEvalWorkdirs();
  const wid = selection?.workdirId ?? null;

  useEffect(() => {
    if (!onSidebarSublist) return;
    onSidebarSublist({
      title: "工作目录",
      items: workdirs.map((wd) => {
        const active = selection?.workdirId === wd.id;
        return {
          id: wd.id,
          label: wd.title,
          subtitle: wd.error ? "读取失败" : `${wd.batches.length} 批次`,
          active,
          bad: Boolean(wd.error),
          onSelect: () => {
            if (active) return;
            const target = wd.batches[0];
            if (target) {
              setSelection({ workdirId: wd.id, batchId: target.id });
            }
          },
        };
      }),
      loading,
      error: loadError,
      emptyText: "还没有工作目录",
    });
  }, [
    onSidebarSublist,
    workdirs,
    selection?.workdirId,
    loading,
    loadError,
    setSelection,
  ]);

  const overview = useEvalOverviewData(wid, selectedBatch, dataRevision);
  const { data } = overview;

  const refreshAfterRun = useCallback(() => {
    setDataRevision((value) => value + 1);
    // 报告清单随终态刷新（运行完成自动出报告）。
    if (wid !== null && selectedBatch !== null) {
      api
        .listEvalReports(wid, selectedBatch.id)
        .then((reports) => {
          setReportCount(reports.length);
          setReports(reports);
        })
        .catch(() => setReportCount(0));
    }
  }, [wid, selectedBatch]);

  const runWatch = useEvalRunWatch({
    wid: wid ?? "",
    batch: selectedBatch?.id ?? "",
    onFinish: refreshAfterRun,
    onItem: (event) => {
      setJudgeDone((prev) =>
        event.phase === "dimension"
          ? { ...prev, dim: prev.dim + 1 }
          : { ...prev, pair: prev.pair + 1 },
      );
      if (event.status === "succeeded") {
        setJudgeDoneItems((prev) => {
          const next = {
            dim: new Set(prev.dim),
            pair: new Set(prev.pair),
          };
          (event.phase === "dimension" ? next.dim : next.pair).add(event.item);
          return next;
        });
      }
    },
  });

  // 换选打分批次：清 judge 计数、拉一次报告清单（终态由 refreshAfterRun 补拉）。
  if (
    wid !== null &&
    selectedBatch !== null &&
    reportsCheckedFor !== selectedBatch.id
  ) {
    setReportsCheckedFor(selectedBatch.id);
    setJudgeDone({ dim: 0, pair: 0 });
    setJudgeDoneItems({ dim: new Set(), pair: new Set() });
    // 报告计数同步清零：上一批次的残留会让新批次瞬时误判「已完成」。
    setReportCount(0);
    api
      .listEvalReports(wid, selectedBatch.id)
      .then((reports) => {
        setReportCount(reports.length);
        setReports(reports);
      })
      .catch(() => setReportCount(0));
  }

  const pageState = pageStateOf({
    selected: selectedBatch !== null,
    running: runWatch.running,
    samplesRunId: data.samples?.run_id ?? null,
    reportCount,
  });

  // 画布随页面状态切（12 页骨架稿口径）：评测概览＝未开始/空态的画布；跑过
  // （评分中/已完成/已中断）即落条目标浏览视图（首个启用页签）。每次选中只
  // 自动切一次——之后再点当前页签回概览不被覆盖（「评测设置」入口在概览头行）。
  const autoSwitchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (view !== "overview" || selectedBatch === null) return;
    if (autoSwitchedFor.current === selectedBatch.id) return;
    if (
      pageState === "running" ||
      pageState === "completed" ||
      pageState === "interrupted"
    ) {
      autoSwitchedFor.current = selectedBatch.id;
      const config = selectedBatch.config;
      const enabled = (key: EvalView): boolean => {
        if (key === "judge-dim") return config.dimension_scoring;
        if (key === "judge-pair") return config.pairwise;
        if (key === "human-dim") return config.human.dimension_manual;
        return config.human.pairwise_manual;
      };
      const target = (
        ["judge-dim", "judge-pair", "human-dim", "human-pair"] as EvalView[]
      ).find((key) => enabled(key));
      if (target !== undefined) setView(target);
    }
  }, [pageState, view, selectedBatch]);

  // 人工题单：全量＝参评全集逐素材带其有产物候选（全量通道不落名单——暂存设计
  // 口径，前端从池成员产物集推导）；否则随机∪定向并集过滤有产物候选。没跑过＝null。
  const humanQueue =
    selectedBatch === null
      ? null
      : humanQueueOf(data.pool, data.samples, selectedBatch.config);
  // 基准批次产物集（对比任务按池成员含基准配对——与 judge 对战池同集）。
  const benchmarkMember =
    data.pool === null ? null : (data.pool.find((m) => !m.isCandidate) ?? null);
  const pairBenchmark =
    benchmarkMember === null
      ? null
      : { seq: benchmarkMember.seq, done: benchmarkMember.done };

  const manualDimension = data.manual.filter(
    (score) => score.kind === "dimension",
  ).length;
  const manualPair = data.manual.filter((score) => score.kind === "pair").length;
  const progress = activityProgress({
    config: selectedBatch?.config ?? {
      benchmark: null,
      candidates: [],
      dimension_scoring: false,
      dimensions: [],
      human: {
        dimension_manual: false,
        full: false,
        pairwise_manual: false,
        random_enabled: false,
        targeted_enabled: false,
      },
      judges: [],
      pairwise: false,
    },
    pool: data.pool,
    humanQueue,
    manualDimension,
    manualPair,
    judgeDimensionDone: judgeDone.dim,
    judgePairDone: judgeDone.pair,
  });

  const openSettings = useCallback((target: SettingsTarget) => {
    setSettingsTarget(target);
    setView("settings");
  }, []);

  async function startRun(): Promise<void> {
    if (wid === null || selectedBatch === null || busy) return;
    setBusy(true);
    setActionError("");
    try {
      const accepted = await api.startEvalRun(wid, selectedBatch.id);
      setJudgeDone({ dim: 0, pair: 0 });
      setJudgeDoneItems({ dim: new Set(), pair: new Set() });
      // 题单随运行落盘（随机抽检不依赖 judge、可先跑可并行）——受理即刷新。
      setDataRevision((value) => value + 1);
      runWatch.reportAccepted(accepted.run_id);
    } catch (reason) {
      setActionError(reportError(reason) ?? "");
    } finally {
      setBusy(false);
    }
  }

  async function stopRun(): Promise<void> {
    if (wid === null || selectedBatch === null || busy) return;
    setBusy(true);
    try {
      await api.stopEvalRun(wid, selectedBatch.id);
      toast("已请求停止——当前调用在安全点停下");
    } catch (reason) {
      setActionError(reportError(reason) ?? "");
    } finally {
      setBusy(false);
    }
  }

  if (view === "settings" && settingsTarget !== null) {
    const widEntry = workdirs.find((entry) => entry.id === settingsTarget.wid);
    const batch =
      settingsTarget.batchId === null
        ? null
        : (widEntry?.batches.find((entry) => entry.id === settingsTarget.batchId) ??
          null);
    return (
      <EvalSettings
        wid={settingsTarget.wid}
        batch={batch}
        existing={widEntry?.batches ?? []}
        onBack={() => setView("overview")}
        onSaved={(saved: components["schemas"]["EvalBatchView"]) => {
          setSelection({ workdirId: settingsTarget.wid, batchId: saved.id });
          setView("overview");
          reload();
        }}
      />
    );
  }

  if (view === "report" && wid !== null && selectedBatch !== null) {
    return (
      <EvalReportView
        wid={wid}
        batch={selectedBatch}
        batches={data.batches}
        reports={reports}
        onBack={() => setView("overview")}
      />
    );
  }

  const selector = (
    <EvalBatchSelector
      workdirs={workdirs}
      value={selection}
      loading={loading}
      loadError={loadError}
      statusClass={STATE_BADGE[pageState].tone}
      onSelect={setSelection}
      onNew={(targetWid) => openSettings({ wid: targetWid, batchId: null })}
      onOpen={reload}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="eval-overview">
      <EvalTopbar
        selector={selector}
        progress={progress}
        tabEnabled={(key) => {
          if (selectedBatch === null) return false;
          const config = selectedBatch.config;
          if (key === "judge-dim") return config.dimension_scoring;
          if (key === "judge-pair") return config.pairwise;
          if (key === "human-dim") return config.human.dimension_manual;
          return config.human.pairwise_manual;
        }}
        activeView={
          view === "overview" || view === "settings" || view === "report" ? null : view
        }
        onTabSelect={(key) => setView(key ?? "overview")}
        pageState={pageState}
        onOpenHuman={() => setHumanDialogOpen(true)}
        onStart={() => void startRun()}
        onStop={() => void stopRun()}
        onOpenReport={() => setView("report")}
        busy={busy}
      />
      {actionError !== "" && (
        <p role="alert" className="shrink-0 px-6 pb-1 text-t-sm text-bad-ink">
          {actionError}
        </p>
      )}
      <div
        className={cn(
          "min-h-0 flex-1 px-6 pb-6",
          view === "judge-dim" ||
            view === "judge-pair" ||
            view === "human-dim" ||
            view === "human-pair"
            ? "overflow-hidden pb-4"
            : "overflow-y-auto",
        )}
      >
        {selectedBatch === null ? (
          <section className="mt-10 flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-10 text-center shadow-(--sh-1)">
            <h2 className="text-t-xl font-medium text-text-1">还没有打分批次</h2>
            <p className="text-t-sm text-n-500">
              选一个工作目录，新建打分批次开始评测。
            </p>
            {workdirs.length > 0 &&
              (() => {
                const fallbackWid = selection?.workdirId ?? workdirs[0]?.id;
                return fallbackWid === undefined ? null : (
                  <Button
                    variant="default"
                    onClick={() => openSettings({ wid: fallbackWid, batchId: null })}
                  >
                    新建打分批次
                  </Button>
                );
              })()}
          </section>
        ) : view === "overview" ? (
          <EvalOverviewPanel
            batch={selectedBatch}
            pageState={pageState}
            batches={data.batches}
            strategies={data.strategies}
            samples={data.samples}
            pool={data.pool}
            humanQueue={humanQueue}
            onOpenSettings={() =>
              selection !== null &&
              openSettings({ wid: selection.workdirId, batchId: selectedBatch.id })
            }
          />
        ) : view === "judge-dim" || view === "judge-pair" ? (
          selection !== null && (
            <JudgeItemsView
              wid={selection.workdirId}
              batch={selectedBatch}
              batches={data.batches}
              samples={data.samples}
              items={data.items}
              judgeDoneItems={judgeDoneItems}
            />
          )
        ) : view === "human-dim" ? (
          selection !== null && (
            <div className="h-full">
              <HumanDimensionView
                wid={selection.workdirId}
                batch={selectedBatch}
                sampleQueue={humanQueue}
                manual={data.manual}
                onManualChanged={() => setDataRevision((value) => value + 1)}
              />
            </div>
          )
        ) : (
          selection !== null && (
            <div className="h-full">
              <HumanPairView
                wid={selection.workdirId}
                batch={selectedBatch}
                sampleQueue={humanQueue}
                benchmark={pairBenchmark}
                manual={data.manual}
                onManualChanged={() => setDataRevision((value) => value + 1)}
              />
            </div>
          )
        )}
      </div>
      {humanDialogOpen && wid !== null && selectedBatch !== null && (
        <HumanRangeDialog
          wid={wid}
          batch={selectedBatch}
          itemCount={data.itemCount}
          onClose={() => setHumanDialogOpen(false)}
          onSaved={() => {
            // 弹窗保存后数据链刷新（题单在下次运行按新配置生成）。
            setHumanDialogOpen(false);
            setDataRevision((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}
