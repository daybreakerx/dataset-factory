/**
 * 人工对比视图（12 页「人工对比」稿）：左列＝对比打分任务队列（一条任务＝
 * 同一素材的一对候选，池成员两两组合含基准），右画布＝素材舞台＋参照通栏条＋
 * 候选 A/B 并排两栏＋对比判断面板收底（三选段控件＋理由单行选填）。
 *
 * 既定口径（Docs/页面 · 人工对比）：A/B 位次由同素材盲化序决定，界面不显批次
 * 号／模型名／文件名；不显 judge 读数（防锚定）；完成＝选了判定即完成（对比侧
 * 无低分必填概念）；编辑即时静默保存、切走（换任务）即视为提交。
 */
import { ChevronDownIcon, ChevronUpIcon, InfoIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../../api";
import type { EvalBatchView, ManualScoreView } from "../../../../api/eval";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { reportError } from "../../../../lib/feedback";
import { cn } from "../../../../lib/utils";
import {
  annotatorId,
  isPairComplete,
  type PairAnswers,
  type PairTask,
  pairKey,
  pairTasks,
  winnerFromRecord,
} from "./annotator";

interface Props {
  wid: string;
  batch: EvalBatchView;
  /** 题单（与人工维度同源）；null＝还没跑过或产物未知（人工样本尚未生成）。 */
  sampleQueue: { item: string; candidates: number[] }[] | null;
  /** 基准批次产物集（无基准或池未知＝null）——对比任务按池成员（含基准）配对。 */
  benchmark: { seq: number; done: ReadonlySet<string> } | null;
  manual: ManualScoreView[];
  onManualChanged: () => void;
}

/** 既有记录的原始形状（判定侧别在带入时按任务 A 位换算）。 */
interface PairRecord {
  a: number;
  b: number;
  winner: string | null;
  reason: string;
}

const EMPTY_ANSWERS: PairAnswers = { winner: null, reason: "" };

export function HumanPairView({
  wid,
  batch,
  sampleQueue,
  benchmark,
  manual,
  onManualChanged,
}: Props) {
  const tasks = useMemo(
    () => (sampleQueue === null ? [] : pairTasks(sampleQueue, benchmark)),
    [sampleQueue, benchmark],
  );
  // 既有记录：素材 × 无序批次对 → 原始记录（A 侧判定按任务位次换算带入）。
  const doneMap = useMemo(() => {
    const map = new Map<string, PairRecord>();
    for (const record of manual) {
      if (record.kind !== "pair") continue;
      if (record.a_batch === null || record.a_batch === undefined) continue;
      if (record.b_batch === null || record.b_batch === undefined) continue;
      map.set(pairKey(record.item, record.a_batch, record.b_batch), {
        a: record.a_batch,
        b: record.b_batch,
        winner: record.winner ?? null,
        reason: record.reason ?? "",
      });
    }
    return map;
  }, [manual]);
  // 数据链刷新会换 doneMap 身份而任务不变——effect 走 ref 读最新值，不入依赖。
  const doneMapRef = useRef(doneMap);
  doneMapRef.current = doneMap;
  // 已落库载荷登记（key → payload）：服务端已有的记录不再重放 PUT。
  const savedPayloadsRef = useRef(new Map<string, string>());

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [answers, setAnswers] = useState<PairAnswers>(EMPTY_ANSWERS);
  const [savingError, setSavingError] = useState("");
  const [reference, setReference] = useState<string | null>(null);
  const [textA, setTextA] = useState<string | null>(null);
  const [textB, setTextB] = useState<string | null>(null);
  const task: PairTask | null = tasks[selected] ?? null;
  const benchmarkSeq = batch.config.benchmark ?? null;

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (keyword === "") return tasks;
    return tasks.filter((entry) => entry.item.toLowerCase().includes(keyword));
  }, [tasks, query]);

  // 换任务即提交（既定口径）：上一任务草稿落库，再带入新任务既有记录。
  // prevDraft 模式——草稿真身在 ref（渲染期同步），保存按任务身份比对。
  const draftRef = useRef<{
    task: { item: string; aBatch: number; bBatch: number };
    answers: PairAnswers;
  } | null>(null);
  draftRef.current =
    task === null
      ? null
      : {
          task: { item: task.item, aBatch: task.aBatch, bBatch: task.bBatch },
          answers,
        };

  function saveTask(
    target: { item: string; aBatch: number; bBatch: number },
    draft: PairAnswers,
  ): void {
    if (!isPairComplete(draft)) return;
    const key = pairKey(target.item, target.aBatch, target.bBatch);
    const payload = JSON.stringify(draft);
    if (savedPayloadsRef.current.get(key) === payload) return;
    savedPayloadsRef.current.set(key, payload);
    void api
      .putManualScore(wid, batch.id, {
        a_batch: target.aBatch,
        annotator: annotatorId(),
        b_batch: target.bBatch,
        item: target.item,
        kind: "pair",
        reason: draft.reason.trim() === "" ? null : draft.reason,
        winner: draft.winner ?? "tie",
      })
      .then(() => onManualChanged())
      .catch((reason: unknown) => {
        if (savedPayloadsRef.current.get(key) === payload) {
          savedPayloadsRef.current.delete(key);
        }
        setSavingError(reportError(reason) ?? "");
      });
  }

  const prevIdentityRef = useRef<{
    item: string;
    aBatch: number;
    bBatch: number;
  } | null>(null);

  // 任务切换：落库上一任务 → 带入新任务既有记录与 caption。触发源＝「任务身份
  // ＋基准位」装载键（数据链刷新身份不变不重放）；doneMap 经 ref 读最新值。
  // 切走任务的最新草稿＝本渲染 draftRef 里的 answers（setAnswers 尚未重置）；
  // 身份用 prevIdentityRef——若配「上次 effect 快照」的旧答案，会把更早任务的
  // 判定错存到新任务键上（跨任务幽灵落库）。
  const currentKey =
    task === null ? null : pairKey(task.item, task.aBatch, task.bBatch);
  const loadKey = currentKey === null ? null : `${currentKey}::${benchmarkSeq}`;
  const currentKeyRef = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 手动管理触发源（装载键）；saveTask/wid/task 每渲染重建，入列反而重放带入。
  useEffect(() => {
    const previous = prevIdentityRef.current;
    prevIdentityRef.current =
      task === null
        ? null
        : { item: task.item, aBatch: task.aBatch, bBatch: task.bBatch };
    if (
      previous !== null &&
      (task === null ||
        previous.item !== task.item ||
        previous.aBatch !== task.aBatch ||
        previous.bBatch !== task.bBatch)
    ) {
      const latest = draftRef.current?.answers;
      if (latest !== undefined) saveTask(previous, latest);
    }
    if (task === null) return;
    const switched = currentKeyRef.current !== currentKey;
    currentKeyRef.current = currentKey;
    if (switched && currentKey !== null) {
      const record = doneMapRef.current.get(currentKey);
      const existing: PairAnswers =
        record === undefined
          ? EMPTY_ANSWERS
          : {
              winner: winnerFromRecord(
                { a_batch: record.a, b_batch: record.b, winner: record.winner },
                task,
              ),
              reason: record.reason ?? "",
            };
      setAnswers(existing);
      if (record !== undefined) {
        // 服务端已有这份记录——登记为已落库，完成效应不重放 PUT。
        savedPayloadsRef.current.set(currentKey, JSON.stringify(existing));
      }
      setSavingError("");
    }
    // 带入该任务的 caption（参照＋A/B 两侧；盲化——只以「参照／候选 A/B」呈现）。
    // 闭包里用的收窄副本（异步回调不保留外层收窄）。
    const activeTask = task;
    let cancelled = false;
    setReference(null);
    setTextA(null);
    setTextB(null);
    async function load(): Promise<void> {
      const [ref, a, b] = await Promise.all([
        benchmarkSeq === null
          ? Promise.resolve(null)
          : api.readCaption(wid, `s${benchmarkSeq}`, activeTask.item).catch(() => null),
        api
          .readCaption(wid, `s${activeTask.aBatch}`, activeTask.item)
          .catch(() => null),
        api
          .readCaption(wid, `s${activeTask.bBatch}`, activeTask.item)
          .catch(() => null),
      ]);
      if (!cancelled) {
        setReference(ref);
        setTextA(a);
        setTextB(b);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [loadKey]);

  // 答案变更入口：判定选出即落库。落库由编辑入口直接触发而非 [answers, task]
  // effect——切任务的过渡渲染上「新任务 × 旧答案」会被 effect 误判为完成，把
  // 上一任务的判定存到新任务的键上（跨任务幽灵落库）。
  function applyAnswers(updater: (prev: PairAnswers) => PairAnswers): void {
    const next = updater(answers);
    setAnswers(next);
    if (task !== null && isPairComplete(next)) {
      saveTask({ item: task.item, aBatch: task.aBatch, bBatch: task.bBatch }, next);
    }
  }

  // 卸载兜底：最后一个任务的草稿也要落库（切视图／换打分批次）。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在卸载时执行一次；saveTask 每渲染重建，入列反而让兜底反复触发。
  useEffect(
    () => () => {
      const last = draftRef.current;
      if (last !== null) saveTask(last.task, last.answers);
    },
    [],
  );

  if (sampleQueue === null) {
    return (
      <section className="mt-2 rounded-xl border border-border bg-card p-8 text-center shadow-(--sh-1)">
        <h2 className="text-t-xl font-medium text-text-1">人工样本尚未生成</h2>
        <p className="mt-2 text-t-sm text-n-500">开始评分后生成。</p>
      </section>
    );
  }
  if (tasks.length === 0) {
    return (
      <section className="mt-2 rounded-xl border border-border bg-card p-8 text-center shadow-(--sh-1)">
        <h2 className="text-t-xl font-medium text-text-1">暂无可对比的任务</h2>
        <p className="mt-2 text-t-sm text-n-500">
          同一素材至少要有两条候选产物才会生成对比任务。
        </p>
      </section>
    );
  }

  const position = task === null ? -1 : filtered.indexOf(task);
  const done = (entry: PairTask): boolean =>
    doneMap.has(pairKey(entry.item, entry.aBatch, entry.bBatch));
  const currentDone = task !== null && isPairComplete(answers);
  const undone = filtered.filter((entry) => !done(entry));
  const finished = filtered.filter((entry) => done(entry));

  return (
    <div className="mt-2 flex h-full min-h-0 gap-0" data-testid="human-pair-view">
      {/* 左列：任务队列（盲化——只写「对比打分_N」，不带文件名与批次） */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-border">
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="text-t-md font-medium text-text-1">任务</span>
        </div>
        <div className="relative px-3 pb-2">
          <SearchIcon className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-n-400" />
          <Input
            type="search"
            aria-label="搜索任务"
            placeholder="搜索任务"
            className="pl-8"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex items-center gap-2 px-3 py-1">
            <span className="h-3.5 w-[3px] rounded-full bg-primary" />
            <span className="text-t-xs font-medium text-primary">
              未完成 {undone.length}
            </span>
          </div>
          {undone.map((entry) => {
            const index = tasks.indexOf(entry);
            return (
              <PairTaskRow
                key={pairKey(entry.item, entry.aBatch, entry.bBatch)}
                index={index}
                active={index === selected}
                onSelect={setSelected}
              />
            );
          })}
          {finished.length > 0 && (
            <div className="mt-1 flex items-center gap-2 border-t border-border px-3 py-1">
              <span className="h-3.5 w-[3px] rounded-full bg-ok-ink" />
              <span className="text-t-xs font-medium text-ok-ink">
                已完成 {finished.length}
              </span>
            </div>
          )}
          {finished.map((entry) => {
            const index = tasks.indexOf(entry);
            return (
              <PairTaskRow
                key={pairKey(entry.item, entry.aBatch, entry.bBatch)}
                index={index}
                active={index === selected}
                onSelect={setSelected}
              />
            );
          })}
        </div>
      </aside>
      {/* 右画布 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 px-4 py-2">
          <span className="min-w-0 flex-1 truncate text-t-md font-medium text-text-1">
            {task === null ? "未选择任务" : task.item}
          </span>
          <span className="text-t-sm text-n-500">
            {position + 1} / {filtered.length}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上一条"
            disabled={position <= 0}
            onClick={() => setSelected(selected - 1)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下一条"
            disabled={position < 0 || position >= filtered.length - 1}
            onClick={() => {
              const next = filtered[position + 1];
              if (next !== undefined) setSelected(tasks.indexOf(next));
            }}
          >
            <ChevronDownIcon />
          </Button>
        </div>
        {task !== null && (
          <>
            <div className="mx-4 flex h-[44vh] min-h-[100px] shrink-0 items-center justify-center rounded-xl border border-border bg-n-100 p-3">
              {/\.(mp4|webm|mov|avi|mkv|m4v)$/i.test(task.item) ? (
                <video
                  src={`/api/workdirs/${encodeURIComponent(wid)}/items/${encodeURIComponent(task.item)}/asset`}
                  controls
                  muted
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <img
                  src={`/api/workdirs/${encodeURIComponent(wid)}/items/${encodeURIComponent(task.item)}/asset`}
                  alt={task.item}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3">
              {/* 参照通栏条（无基准不渲染，A/B 上移补位） */}
              {benchmarkSeq !== null && (
                <div className="flex flex-col gap-1">
                  <span className="text-t-xs font-medium text-n-500">参照</span>
                  <p
                    className="line-clamp-2 rounded-lg border border-border bg-card p-3 text-t-sm leading-(--lh-loose) text-text-2"
                    title={reference ?? undefined}
                  >
                    {reference === null ? "正在读取…" : reference}
                  </p>
                </div>
              )}
              {/* 候选 A/B 并排两栏（对比评估的可用性核心＝两文本并排逐句比对） */}
              <div className="flex gap-4">
                <CaptionColumn label="候选 A" text={textA} />
                <CaptionColumn label="候选 B" text={textB} />
              </div>
              {/* 对比判断面板收底：头（含状态）→ 规则行 → 控件行 */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-t-md font-medium text-text-1">对比判断</span>
                  <span className="min-w-0 flex-1" />
                  <span
                    className={cn(
                      "flex items-center gap-1.5 text-t-sm",
                      currentDone ? "text-ok-ink" : "text-n-500",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        currentDone ? "bg-ok-ink" : "bg-primary",
                      )}
                    />
                    {currentDone ? "已完成 · 已自动保存" : "进行中 · 已自动保存"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <InfoIcon className="size-4 shrink-0 text-n-500" />
                  <span className="text-t-sm text-text-3">
                    只比整体，不按维度打分；准确性优先，幻觉一票否决——任一候选有编造直接判负；都不编造时，比谁更准、更全。
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-(--h-md) shrink-0 gap-0.5 rounded-lg bg-muted p-0.5"
                    role="radiogroup"
                    aria-label="对比判定"
                  >
                    {(
                      [
                        ["A", "候选 A 更好"],
                        ["tie", "不相上下"],
                        ["B", "候选 B 更好"],
                      ] as const
                    ).map(([value, label]) => (
                      <label
                        key={value}
                        className={cn(
                          "inline-flex h-full cursor-pointer items-center rounded-md px-3 text-t-sm has-focus-visible:outline-2 has-focus-visible:outline-ring",
                          answers.winner === value
                            ? "bg-card font-medium text-text-1 shadow-(--sh-1)"
                            : "text-text-3 hover:text-text-1",
                        )}
                      >
                        <input
                          type="radio"
                          name={`pair-winner-${task?.item ?? ""}-${task?.aBatch ?? ""}-${task?.bBatch ?? ""}`}
                          value={value}
                          checked={answers.winner === value}
                          className="sr-only"
                          onChange={() =>
                            applyAnswers((prev) => ({ ...prev, winner: value }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <Input
                    aria-label="理由（选填）"
                    placeholder="理由（选填）"
                    className="min-w-0 flex-1"
                    value={answers.reason}
                    onChange={(event) =>
                      applyAnswers((prev) => ({
                        ...prev,
                        reason: event.currentTarget.value,
                      }))
                    }
                  />
                </div>
                {savingError !== "" && (
                  <p role="alert" className="text-t-sm text-bad-ink">
                    {savingError}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PairTaskRow({
  index,
  active,
  onSelect,
}: {
  index: number;
  active: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <button
      type="button"
      aria-current={active || undefined}
      className={cn(
        "flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-t-sm hover:bg-accent",
        // 选中态照稿（12 页家族量测）：info 浅底＋info 边＋主色字。
        active && "border-info-bd bg-info-bg font-medium text-primary",
      )}
      onClick={() => onSelect(index)}
    >
      <span className="min-w-0 flex-1 truncate text-text-2">对比打分_{index + 1}</span>
    </button>
  );
}

function CaptionColumn({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-t-xs font-medium text-n-500">{label}</span>
      <p className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border bg-card p-3 text-t-sm leading-(--lh-loose) text-text-2">
        {text === null ? "正在读取…" : text}
      </p>
    </div>
  );
}
