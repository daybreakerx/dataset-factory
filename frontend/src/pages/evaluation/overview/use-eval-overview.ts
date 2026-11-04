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
  /** 首个被测批次的条目行（条目标左列与素材总数同源）。 */
  items: ItemRowView[] | null;
  itemCount: number | null;
}

const EMPTY: EvalOverviewData = {
  batches: [],
  strategies: [],
  samples: null,
  manual: [],
  items: null,
  itemCount: null,
};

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
        // 素材清单与总数取首个被测批次的条目视图（各候选同素材，任一批次即全集）。
        const firstCandidate =
          activeBatch.config.candidates[0] === undefined
            ? null
            : `s${activeBatch.config.candidates[0]}`;
        const items = await (firstCandidate === null
          ? Promise.resolve([] as ItemRowView[])
          : api
              .listItems(activeWid, firstCandidate)
              .then((view) => Object.values(view.groups).flat())
              .catch(() => null));
        if (cancelled) return;
        setData({
          batches,
          strategies,
          samples,
          manual,
          items,
          itemCount: items === null ? null : items.length,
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
