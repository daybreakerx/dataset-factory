/**
 * 评测概览的取数链：选中打分批次后装载概览三区与活动滑块要用的全部只读数据
 * ——打标批次（sN 名）、裁判策略名、题单与人工进度、人工打分计数、素材总数。
 * 全部只读、并发装载、单点失败不拦页面（对应区降级为「读取失败」）。
 */
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../api";
import type {
  EvalBatchView,
  EvalSamplesView,
  ManualScoreView,
} from "../../../api/eval";
import type { components } from "../../../api-types.gen";

type BatchView = components["schemas"]["BatchView"];
type StrategyView = components["schemas"]["StrategyView"];
type ItemRowView = components["schemas"]["ItemRowView"];

export interface EvalOverviewData {
  batches: BatchView[];
  strategies: StrategyView[];
  samples: EvalSamplesView | null;
  manual: ManualScoreView[];
  /** 首个成功装载的被测批次条目行（条目浏览列的数据源）。 */
  items: ItemRowView[] | null;
  /** 参评条目数（任一被测批次有产物的条目并集）——judge 总量与题数上限同源。 */
  itemCount: number | null;
  /** 参评条目主干并集（全量人工题单的数据源；全视图失败＝null）。 */
  participatingStems: string[] | null;
}

const EMPTY: EvalOverviewData = {
  batches: [],
  strategies: [],
  samples: null,
  manual: [],
  items: null,
  itemCount: null,
  participatingStems: null,
};

/** listItems 的返回形状（helper 的入参类型）。 */
type ItemsView = Awaited<ReturnType<typeof api.listItems>>;

/**
 * 参评条目全集＝各被测批次条目状态为 done（有产物 caption）的素材主干并集——
 * 与后端 runner 的参评规则对齐（无任何 caption 的素材不参评）。全量通道不落
 * 名单（暂存设计口径），人工题单在此推导。
 */
export function unionDoneStems(views: readonly (ItemsView | null)[]): string[] {
  const stems = new Set<string>();
  for (const view of views) {
    if (view === null) continue;
    for (const row of Object.values(view.groups).flat()) {
      if (row.status === "done") stems.add(row.item);
    }
  }
  return [...stems].sort();
}

/** 装载概览数据；batch 为 null（无选择）时清空。 */
export function useEvalOverviewData(
  wid: string | null,
  batch: EvalBatchView | null,
  revision: number,
): { data: EvalOverviewData; loadError: string | null; reload: () => void } {
  const [data, setData] = useState<EvalOverviewData>(EMPTY);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inner, setInner] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision/inner are reload triggers after run completion or in-page refresh.
  useEffect(() => {
    if (wid === null || batch === null) {
      setData(EMPTY);
      setLoadError(null);
      return;
    }
    // 闭包里用的收窄副本（TS 不为嵌套函数保留外层 const 的 null 收窄）。
    const activeWid = wid;
    const activeBatch = batch;
    let cancelled = false;
    async function load(): Promise<void> {
      setLoadError(null);
      try {
        const [batches, strategies, samples, manual] = await Promise.all([
          api.listBatches(activeWid),
          api.listStrategies().catch(() => [] as StrategyView[]),
          api.getEvalSamples(activeWid, activeBatch.id).catch(() => null),
          api
            .listManualScores(activeWid, activeBatch.id)
            .catch(() => [] as ManualScoreView[]),
        ]);
        // 条目视图按被测批次各取一份：浏览列用首个成功视图，参评全集取
        // 「任一批次有产物」的并集（单批失败不拖垮整体，全失败才算未知）。
        const itemViews = await Promise.all(
          activeBatch.config.candidates.map((seq) =>
            api.listItems(activeWid, `s${seq}`).catch(() => null),
          ),
        );
        const firstView = itemViews.find((view) => view !== null) ?? null;
        const items =
          firstView === null ? null : Object.values(firstView.groups).flat();
        const participatingStems = unionDoneStems(itemViews);
        if (cancelled) return;
        setData({
          batches,
          strategies,
          samples,
          manual,
          items,
          itemCount: firstView === null ? null : participatingStems.length,
          participatingStems: firstView === null ? null : participatingStems,
        });
      } catch (reason) {
        if (cancelled) return;
        setData(EMPTY);
        setLoadError(errorMessage(reason));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [wid, batch, revision + inner]);

  return { data, loadError, reload: () => setInner((value) => value + 1) };
}
