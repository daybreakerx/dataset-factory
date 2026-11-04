/**
 * 评测页的工作目录×打分批次数据链：清单装载、成对选择与跨重启恢复。
 * 与打标页 useWorkdirBatches 同构但独立（两域批次空间不同：sN vs eN，页面互斥
 * 不共享文件）——清单装载失败只报文字不拦页面，弹层按行降级。
 */
import type { Dispatch, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../../api";
import type { components } from "../../../api-types.gen";
import {
  EVAL_SELECTION_KEY,
  isEvalSelection,
  readStoredJson,
  writeStoredJson,
} from "../../../lib/ui-storage";

export type EvalBatchView = components["schemas"]["EvalBatchView"];

export interface WorkdirEvalBatches {
  id: string;
  title: string;
  path?: string;
  batches: EvalBatchView[];
  error?: string;
}

export interface EvalBatchSelection {
  workdirId: string;
  batchId: string;
}

/** 全量装载：工作目录清单＋各自的打分批次（单目录失败按行降级，不拦整体）。 */
export async function loadWorkdirEvalBatches(): Promise<WorkdirEvalBatches[]> {
  const directories = await api.listWorkdirs();
  return Promise.all(
    directories.map(async (entry) => {
      try {
        return {
          id: entry.id,
          title: entry.title,
          path: entry.path,
          batches: await api.listEvalBatches(entry.id),
        };
      } catch (reason) {
        return {
          id: entry.id,
          title: entry.title,
          path: entry.path,
          batches: [],
          error: errorMessage(reason),
        };
      }
    }),
  );
}

/**
 * 装载＋成对选择：选择以成对身份取数（换目录即换批次），过期请求不能覆盖新选择；
 * 选择跨重启恢复（对装载结果校验，对不上就放弃回 null）。
 */
export function useEvalWorkdirs(): {
  workdirs: WorkdirEvalBatches[];
  setWorkdirs: Dispatch<SetStateAction<WorkdirEvalBatches[]>>;
  selection: EvalBatchSelection | null;
  setSelection: Dispatch<SetStateAction<EvalBatchSelection | null>>;
  loading: boolean;
  loadError: string | null;
  /** 换选择后驱动重拉（新建／删除打分批次后调用 reload 清单）。 */
  reload: () => void;
  selectedBatch: EvalBatchView | null;
} {
  const [workdirs, setWorkdirs] = useState<WorkdirEvalBatches[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selection, setSelection] = useState<EvalBatchSelection | null>(null);
  const [revision, setRevision] = useState(0);
  const restoreRef = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision reloads the registry after eval batch mutations.
  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setLoading(true);
      setLoadError(null);
      try {
        const list = await loadWorkdirEvalBatches();
        if (cancelled) return;
        setWorkdirs(list);
        // 恢复只做一次：对装载结果校验，目录或批次已不存在就放弃（脏选择不落地）。
        if (restoreRef.current) {
          restoreRef.current = false;
          const stored = readStoredJson(EVAL_SELECTION_KEY, isEvalSelection);
          if (
            stored !== null &&
            list.some(
              (entry) =>
                entry.id === stored.workdirId &&
                entry.batches.some((batch) => batch.id === stored.batchId),
            )
          ) {
            setSelection(stored);
          }
        }
      } catch (reason) {
        if (cancelled) return;
        setWorkdirs([]);
        // 只接非连接类（连接类已由 reportError 转浮层）。
        const message = errorMessage(reason);
        setLoadError(message.includes("连接") ? null : message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [revision]);

  // 选择落盘在 setter 外独立完成（App 层 usePersistedState 先例之外的页内惯例：
  // 选择要对着清单校验，装载失败时不落盘）。
  useEffect(() => {
    if (selection !== null) writeStoredJson(EVAL_SELECTION_KEY, selection);
  }, [selection]);

  const selectedBatch =
    selection === null
      ? null
      : (workdirs
          .find((entry) => entry.id === selection.workdirId)
          ?.batches.find((batch) => batch.id === selection.batchId) ?? null);

  return {
    workdirs,
    setWorkdirs,
    selection,
    setSelection,
    loading,
    loadError,
    reload: () => setRevision((value) => value + 1),
    selectedBatch,
  };
}
