/**
 * 评测运行观测域：当前运行探测、SSE 订阅（run-started／item-updated／
 * run-finished 三帧）、断线重连退避与空闲慢轮。与打标页 useRunWatch 同构但
 * 独立实现（评测流无 item-delta 增量帧；item-updated 带 phase，供活动滑块
 * 的 judge 两路逐事件计数）。
 */
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../../api";
import type { EvalRunStatusView } from "../../../api/eval";
import { reportError } from "../../../lib/feedback";

/** item-updated 帧：一次 judge 调用出终态（维度评分或对局）。 */
export interface EvalItemEvent {
  run_id: string;
  batch: string;
  phase: "dimension" | "pair";
  item: string;
  judge: string;
  status: string;
}

function parseItemEvent(data: string): EvalItemEvent | null {
  try {
    const parsed: unknown = JSON.parse(data);
    if (parsed === null || typeof parsed !== "object") return null;
    const event = parsed as Record<string, unknown>;
    if (
      typeof event.run_id !== "string" ||
      typeof event.item !== "string" ||
      typeof event.status !== "string" ||
      (event.phase !== "dimension" && event.phase !== "pair")
    ) {
      return null;
    }
    return {
      run_id: event.run_id,
      batch: typeof event.batch === "string" ? event.batch : "",
      phase: event.phase,
      item: event.item,
      judge: typeof event.judge === "string" ? event.judge : "",
      status: event.status,
    };
  } catch {
    return null;
  }
}

interface Options {
  wid: string;
  batch: string;
  /** 运行终态（completed／interrupted／failed）回调——刷新报告与题单。 */
  onFinish: (status: string) => void;
  /** 每条 judge 成功事件回调（活动滑块计数）。 */
  onItem?: (event: EvalItemEvent) => void;
}

/**
 * 运行观测：running 期间订阅 SSE、断线退避重连；空闲降 15 秒慢轮（发现 CLI
 * 等外部进程启动的运行）。受理成功经 reportAccepted 上报，命令侧（发车／停止）
 * 留在组件调用点。
 */
export function useEvalRunWatch({ wid, batch, onFinish, onItem }: Options) {
  const [status, setStatus] = useState<EvalRunStatusView | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [acceptedRunId, setAcceptedRunId] = useState<string | null>(null);
  const lifecycle = useRef(0);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const itemRef = useRef(onItem);
  itemRef.current = onItem;

  // biome-ignore lint/correctness/useExhaustiveDependencies: acceptedRunId resubscribes the stream after a run is accepted.
  useEffect(() => {
    // 无选择＝无观测对象：停摆（不探测、不排慢轮）——否则空串路径会以 15 秒
    // 慢轮无限打 404（空态页常驻时的实测噪声）；选择落地后本 effect 重跑。
    if (wid === "" || batch === "") {
      setStatus(null);
      setRunning(false);
      setError("");
      return;
    }
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let delay = 1000;
    const generation = ++lifecycle.current;
    let connection = 0;

    function finish() {
      connection += 1;
      clearTimeout(timer);
      source?.close();
      source = null;
      setStatus(null);
      setRunning(false);
      // 空闲慢轮：发现页面未观察的窗口期里新起来的运行（后台标签页暂停）。
      timer = setTimeout(() => {
        if (disposed) return;
        if (document.hidden) {
          timer = setTimeout(() => void connect(), 15000);
          return;
        }
        void connect();
      }, 15000);
    }

    function retry() {
      if (disposed) return;
      connection += 1;
      clearTimeout(timer);
      source?.close();
      source = null;
      timer = setTimeout(() => void connect(), delay);
      delay = Math.min(delay * 2, 10000);
    }

    async function connect(): Promise<void> {
      try {
        const view = await api.currentEvalRun(wid, batch);
        if (disposed) return;
        if (view === null) {
          finish();
          return;
        }
        setStatus(view);
        if (view.status !== "running") {
          // failed 残留可回读（跨进程锁占用经 current 呈现）——终态即收尾。
          if (view.error) setError(view.error);
          finishRef.current(view.status);
          finish();
          return;
        }
        setRunning(true);
        const token = ++connection;
        const stream = new EventSource(
          `/api/workdirs/${encodeURIComponent(wid)}/eval-batches/${encodeURIComponent(batch)}/runs/stream`,
        );
        source = stream;
        const isCurrent = () => !disposed && token === connection;
        stream.onopen = () => {
          if (isCurrent()) {
            delay = 1000;
            setError("");
          }
        };
        stream.addEventListener("item-updated", (event) => {
          if (!isCurrent()) return;
          const parsed = parseItemEvent((event as MessageEvent<string>).data);
          if (parsed === null) return; // 坏帧不打断观测，忽略这一帧
          delay = 1000;
          if (parsed.status === "succeeded") itemRef.current?.(parsed);
        });
        stream.addEventListener("run-finished", (event) => {
          if (!isCurrent()) return;
          try {
            const data: unknown = JSON.parse((event as MessageEvent<string>).data);
            if (
              data !== null &&
              typeof data === "object" &&
              "run_id" in data &&
              "status" in data
            ) {
              const finished = data as { status: string; error?: unknown };
              if (finished.status === "failed") {
                setError(
                  typeof finished.error === "string"
                    ? finished.error
                    : "运行失败，请查看运行记录。",
                );
              }
              finishRef.current(finished.status);
              finish();
            }
          } catch {
            retry();
          }
        });
        stream.onerror = () => {
          if (isCurrent()) retry();
        };
      } catch (reason) {
        if (disposed) return;
        if (reason instanceof ApiError && reason.status === 404) {
          finish();
        } else {
          setError(reportError(reason) ?? "");
          retry();
        }
      }
    }

    void connect();
    return () => {
      disposed = true;
      if (lifecycle.current === generation) lifecycle.current += 1;
      clearTimeout(timer);
      source?.close();
    };
  }, [wid, batch, acceptedRunId]);

  return {
    status,
    running,
    error,
    setError,
    /** 发车受理成功后上报（触发本 effect 重订阅 SSE）。 */
    reportAccepted: setAcceptedRunId,
  };
}
