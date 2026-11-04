/**
 * 评测页（编排薄壳）：以工作目录为基本单位、打分批次（eN）为最小评测单位——
 * 对打标产物逐条打分（judge 自动、人工可选介入）、打完出报告的页面落点。
 *
 * 页内三视图：概览（主页面，默认）／评测设置（打分批次配置表单）／评测报告
 * （五层报告呈现）。设置与报告都从主页面进出，不占主导航——对齐设置页
 * 「页内子视图」的既有形态；视图切换状态页内自持（切页保活由壳层 Activity 承担）。
 */
import type { ReactElement } from "react";
import { useCallback, useState } from "react";

/** 页内视图：overview＝主页面（默认）；settings＝评测设置；report＝评测报告。 */
export type EvalView = "overview" | "settings" | "report";

export function EvaluationPage(): ReactElement {
  const [view, setView] = useState<EvalView>("overview");
  const backToOverview = useCallback(() => setView("overview"), []);

  if (view === "settings") {
    return <EvalSettingsView onBack={backToOverview} />;
  }
  return (
    <div className="flex h-full min-h-0 flex-col p-6" data-testid="eval-overview">
      <h2 className="shrink-0 text-t-2xl font-semibold">评测概览</h2>
      {/* 地基阶段占位：概览三区、批次选择与运行链随主页面阶段落（12 页稿）。 */}
      <p className="mt-4 text-t-sm text-n-600">还没有打分批次。</p>
    </div>
  );
}

/** 评测设置视图（13 页稿）——配置表单随设置页阶段落，此处先立视图骨架。 */
function EvalSettingsView({ onBack }: { onBack: () => void }): ReactElement {
  return (
    <div className="flex h-full min-h-0 flex-col p-6" data-testid="eval-settings">
      <h2 className="shrink-0 text-t-2xl font-semibold">评测设置</h2>
      <p className="mt-4 text-t-sm text-n-600">配置表单建设中。</p>
      <button type="button" onClick={onBack} className="mt-4 self-start text-t-sm">
        返回主页面
      </button>
    </div>
  );
}
