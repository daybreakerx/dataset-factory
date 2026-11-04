/**
 * 评测概览的取数链：选中打分批次后装载概览三区与活动滑块要用的全部只读数据
 * ——打标批次（sN 名）、裁判策略名、题单与人工进度、人工打分计数、条目产物集。
 * 全部只读、并发装载、单点失败不拦页面（对应区降级为「读取失败」）。
 */
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../../api";
import type {
  EvalBatchView,
  EvalSamplesView,
  ManualScoreView,
} from "../../../api/eval";
import type { components } from "../../../api-types.gen";
import type { PoolMember } from "./activity-model";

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
  /** 参评条目数（任一池成员有产物的条目并集）——人工抽检题数上限同源。 */
  itemCount: number | null;
  /** 池成员（被测＋基准）各自的产物素材集——judge 两路总量与人工题单的数据源；
   * 全部被测批次视图读取失败＝null（未知）。基准视图失败按空集降级（只影响对比总量）。 */
  pool: PoolMember[] | null;
}

const EMPTY: EvalOverviewData = {
  batches: [],
  strategies: [],
  samples: null,
  manual: [],
  items: null,
  itemCount: null,
  pool: null,
};

/** listItems 的返回形状（helper 的入参类型）。 */
type ItemsView = Awaited<ReturnType<typeof api.listItems>>;

/**
 * 从条目视图取「有产物」素材集（status=done＝该批次有 caption）——与 runner
 * 的参评规则对齐：无任何 caption 的素材不参评，按「素材×批次」逐对计数。
 */
export function doneStemsOf(view: ItemsView | null): Set<string> {
  const stems = new Set<string>();
  if (view === null) return stems;
  for (const row of Object.values(view.groups).flat()) {
    if (row.status === "done") stems.add(row.item);
  }
  return stems;
}

/**
 * 装载概览数据；batch 为 null（无选择）时清空。
 */
export function useEvalOverviewData(
  wid: string | null,
  batch: EvalBatchView | null,
  revision: number,
): { data: EvalOverviewData; loadError: string | null; reload: () => void } {
  const [data, setData] = useState<EvalOverviewData>(EMPTY);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inner, setInner] = useState(0);
  // 装载身份（wid＋批次 id）：同身份的 revision 刷新**不清空旧数据**——在位换新
  // （人工打分每次落库都会刷数据链，清空会让整页闪一下空态）；换身份才同步回
  // 未知——旧批次的 samples/items 短暂残留会让页面级状态误判（如全新批次被旧
  // 报告数误判成「已完成」、画布错切到条目视图）。
  const loadedForRef = useRef<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision/inner are reload triggers after run completion or in-page refresh.
  useEffect(() => {
    if (wid === null || batch === null) {
      loadedForRef.current = null;
      setData(EMPTY);
      setLoadError(null);
      return;
    }
    const identity = `${wid}::${batch.id}`;
    if (loadedForRef.current !== identity) {
      loadedForRef.current = identity;
      setData(EMPTY);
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
        // 条目视图按池成员（被测＋基准）各取一份：浏览列用首个成功视图，产物集
        // 逐成员提取（单批失败不拖垮整体，被测全失败才算未知）。
        const benchmarkSeq = activeBatch.config.benchmark;
        const seqs: { seq: number; isCandidate: boolean }[] = [
          ...activeBatch.config.candidates.map((seq) => ({
            seq,
            isCandidate: true,
          })),
          ...(benchmarkSeq === null || benchmarkSeq === undefined
            ? []
            : [{ seq: benchmarkSeq, isCandidate: false }]),
        ];
        const views = await Promise.all(
          seqs.map(({ seq }) => api.listItems(activeWid, `s${seq}`).catch(() => null)),
        );
        const pool = seqs.map(({ seq, isCandidate }, index) => ({
          seq,
          isCandidate,
          done: doneStemsOf(views[index] ?? null),
        }));
        const firstView = views.find((view) => view !== null) ?? null;
        const items =
          firstView === null ? null : Object.values(firstView.groups).flat();
        const itemCount = firstView === null ? null : participatingCount(pool);
        if (cancelled) return;
        setData({
          batches,
          strategies,
          samples,
          manual,
          items,
          itemCount,
          pool: firstView === null ? null : pool,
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

/** 参评条目数＝任一池成员有产物的条目并集大小。 */
function participatingCount(pool: readonly PoolMember[]): number {
  const all = new Set<string>();
  for (const member of pool) {
    for (const stem of member.done) all.add(stem);
  }
  return all.size;
}
