/**
 * 评测页（编排薄壳）：以工作目录为基本单位、打分批次（eN）为最小评测单位——
 * 对打标产物逐条打分（judge 自动、人工可选介入）、打完出报告的页面落点。
 *
 * 页内三视图：概览（主页面，默认）／评测设置／评测报告。设置与报告都从主页面
 * 进出，不占主导航；视图切换页内自持（切页保活由壳层 Activity 承担）。
 */
import type { ReactElement } from "react";
import { useCallback, useState } from "react";
import type { components } from "../../api-types.gen";
import { Button } from "../../components/ui/button";
import { EvalBatchSelector } from "./overview/EvalBatchSelector";
import { useEvalWorkdirs } from "./overview/use-eval-workdirs";
import { EvalSettings } from "./settings/EvalSettings";

/** 页内视图：overview＝主页面（默认）；settings＝评测设置。 */
type EvalView = "overview" | "settings";

/** 评测设置的目标：目录＋编辑对象（null＝新建）。 */
interface SettingsTarget {
  wid: string;
  batchId: string | null;
}

export function EvaluationPage(): ReactElement {
  const [view, setView] = useState<EvalView>("overview");
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget | null>(null);
  const evalWorkdirs = useEvalWorkdirs();
  const {
    selection,
    setSelection,
    workdirs,
    loading,
    loadError,
    reload,
    selectedBatch,
  } = evalWorkdirs;

  const openSettings = useCallback((target: SettingsTarget) => {
    setSettingsTarget(target);
    setView("settings");
  }, []);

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
        onSaved={(view: components["schemas"]["EvalBatchView"]) => {
          // 保存回执直接选中（新建落在「未开始」态；编辑保持原选中）。
          setSelection({ workdirId: settingsTarget.wid, batchId: view.id });
          setView("overview");
          reload();
        }}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="eval-overview">
      <header className="flex shrink-0 items-center gap-3 px-6 pt-4 pb-2">
        <EvalBatchSelector
          workdirs={workdirs}
          value={selection}
          loading={loading}
          loadError={loadError}
          onSelect={setSelection}
          onNew={(wid) => openSettings({ wid, batchId: null })}
          onOpen={reload}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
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
        ) : (
          <section className="mt-2 rounded-xl border border-border bg-card p-6 shadow-(--sh-1)">
            <div className="flex items-center gap-3">
              <h2 className="text-t-xl font-medium text-text-1">
                {selectedBatch.id} · {selectedBatch.name}
              </h2>
              <span className="flex-1" />
              <Button
                variant="ghost"
                onClick={() =>
                  openSettings({
                    wid: selection?.workdirId ?? "",
                    batchId: selectedBatch.id,
                  })
                }
              >
                评测设置
              </Button>
            </div>
            {/* 概览三区（评测对象／裁判与维度／评分规模）与运行链随主页面阶段落。 */}
          </section>
        )}
      </div>
    </div>
  );
}
