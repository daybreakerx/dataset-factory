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

export interface EvalOverviewData {
  batches: BatchView[];
  strategies: StrategyView[];
  samples: EvalSamplesView | null;
  manual: ManualScoreView[];
  itemCount: number | null;
}

const EMPTY: EvalOverviewData = {
  batches: [],
  strategies: [],
  samples: null,
  manual: [],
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
        // 素材总数取首个被测批次的条目视图（各候选同素材，任一批次即全集）。
        const firstCandidate =
          activeBatch.config.candidates[0] === undefined
            ? null
            : `s${activeBatch.config.candidates[0]}`;
        const itemCount = await (firstCandidate === null
          ? Promise.resolve(0)
          : api
              .listItems(activeWid, firstCandidate)
              .then((view) =>
                Object.values(view.groups).reduce((acc, rows) => acc + rows.length, 0),
              )
              .catch(() => null));
        if (cancelled) return;
        setData({ batches, strategies, samples, manual, itemCount });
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
