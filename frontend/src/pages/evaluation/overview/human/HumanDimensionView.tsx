/**
 * 人工维度视图（12 页「人工维度／人工评分中（重画）」稿）：左列＝维度打分
 * 任务队列（题单素材 × 候选、每素材独立盲化，未完成／已完成分组），右画布＝
 * 素材舞台＋参照／候选 caption 对照＋维度打分面板（五档钮＋幻觉二选＋理由）。
 *
 * 既定口径：候选以中性序号盲化（不显批次号／模型名，参照栏只标「参照」）；
 * 不显 judge 读数（随机抽检可先于 judge 跑，防锚定）；编辑即时静默保存、
 * 切走（换任务）即视为提交；完成由必填项齐全自动判定（低分必填理由）。
 */
import { ChevronDownIcon, ChevronUpIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../../api";
import type { EvalBatchView, ManualScoreView } from "../../../../api/eval";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { reportError } from "../../../../lib/feedback";
import { cn } from "../../../../lib/utils";
import {
  annotatorId,
  type DimensionAnswers,
  dimensionTasks,
  isComplete,
} from "./annotator";

interface Props {
  wid: string;
  batch: EvalBatchView;
  /** 题单（全量＝参评全集、否则随机∪定向并集；条目只带该素材**有产物**的
   * 被测候选）；null＝还没跑过或产物未知（人工样本尚未生成）。 */
  sampleQueue: { item: string; candidates: number[] }[] | null;
  manual: ManualScoreView[];
  onManualChanged: () => void;
}

/** 任务键：素材 × 批次（manual-scores 的身份同构）。 */
const taskKey = (item: string, batch: number) => `${item}::${batch}`;

export function HumanDimensionView({
  wid,
  batch,
  sampleQueue,
  manual,
  onManualChanged,
}: Props) {
  const tasks = useMemo(
    () => (sampleQueue === null ? [] : dimensionTasks(sampleQueue)),
    [sampleQueue],
  );
  // 既有记录：item × batch → 打分形状（带入面板与完成分组）。
  const doneMap = useMemo(() => {
    const map = new Map<string, DimensionAnswers>();
    for (const record of manual) {
      if (record.kind !== "dimension") continue;
      map.set(taskKey(record.item, record.batch ?? -1), {
        scores: { ...(record.scores ?? {}) },
        reason: record.reason ?? "",
      });
    }
    return map;
  }, [manual]);

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [answers, setAnswers] = useState<DimensionAnswers>({ scores: {}, reason: "" });
  const [savingError, setSavingError] = useState("");
  const [reference, setReference] = useState<string | null>(null);
  const [candidateText, setCandidateText] = useState<string | null>(null);
  const task = tasks[selected] ?? null;
  const benchmarkSeq = batch.config.benchmark ?? null;

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (keyword === "") return tasks;
    return tasks.filter((entry) => entry.item.toLowerCase().includes(keyword));
  }, [tasks, query]);

  // 换任务即提交（既定口径）：把上一任务的草稿落库，再带入新任务的既有记录。
  // prevDraft 模式——草稿的真身永远在 ref（渲染期同步），保存按任务身份比对，
  // 不吃同 commit 里 answers 的时序（切任务瞬间旧草稿不会误存到新任务）。
  const draftRef = useRef<{
    task: { item: string; batch: number };
    answers: DimensionAnswers;
  } | null>(null);
  draftRef.current =
    task === null ? null : { task: { item: task.item, batch: task.batch }, answers };
  const savedRef = useRef<{ key: string; payload: string } | null>(null);

  function saveTask(
    target: { item: string; batch: number },
    draft: DimensionAnswers,
  ): void {
    if (!isComplete(batch.config.dimensions, draft)) return;
    const key = taskKey(target.item, target.batch);
    const payload = JSON.stringify(draft);
    if (savedRef.current?.key === key && savedRef.current.payload === payload) return;
    savedRef.current = { key, payload };
    void api
      .putManualScore(wid, batch.id, {
        annotator: annotatorId(),
        batch: target.batch,
        item: target.item,
        kind: "dimension",
        reason: draft.reason.trim() === "" ? null : draft.reason,
        scores: draft.scores,
      })
      .then(() => onManualChanged())
      .catch((reason: unknown) => setSavingError(reportError(reason) ?? ""));
  }

  const prevDraftRef = useRef<{
    task: { item: string; batch: number };
    answers: DimensionAnswers;
  } | null>(null);

  // 任务切换：落库上一任务 → 带入新任务既有记录与 caption。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 触发源＝任务身份与题单进度；saveTask/wid 每渲染重建，入列会让本 effect 重跑、caption 重载吃掉当前草稿。
  useEffect(() => {
    const previous = prevDraftRef.current;
    prevDraftRef.current = draftRef.current;
    if (
      previous !== null &&
      (task === null ||
        previous.task.item !== task.item ||
        previous.task.batch !== task.batch)
    ) {
      saveTask(previous.task, previous.answers);
    }
    if (task !== null) {
      const existing = doneMap.get(taskKey(task.item, task.batch));
      setAnswers(existing ?? { scores: {}, reason: "" });
      setSavingError("");
    }
    // 带入该任务的 caption（参照＋当前候选；盲化——只以「参照／候选 N」呈现）。
    let cancelled = false;
    if (task !== null) {
      // 闭包里用的收窄副本（异步回调不保留外层 if 的 null 收窄）。
      const activeTask = task;
      setReference(null);
      setCandidateText(null);
      async function load(): Promise<void> {
        const [ref, cand] = await Promise.all([
          benchmarkSeq === null
            ? Promise.resolve(null)
            : api
                .readCaption(wid, `s${benchmarkSeq}`, activeTask.item)
                .catch(() => null),
          api
            .readCaption(wid, `s${activeTask.batch}`, activeTask.item)
            .catch(() => null),
        ]);
        if (!cancelled) {
          setReference(ref);
          setCandidateText(cand);
        }
      }
      void load();
    }
    return () => {
      cancelled = true;
    };
  }, [task, benchmarkSeq, doneMap]);

  // 完成瞬间即落库（不等切走）：完成判定翻转时立即保存当前草稿。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 触发源＝草稿与维度清单；saveTask/onManualChanged 每渲染重建，入列会让落库重放。
  useEffect(() => {
    if (task !== null && isComplete(batch.config.dimensions, answers)) {
      saveTask({ item: task.item, batch: task.batch }, answers);
    }
  }, [answers, task, batch.config.dimensions]);

  // 卸载兜底：最后一个任务的草稿也要落库（切视图／换打分批次）。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在卸载时执行一次；saveTask 每渲染重建，入列反而让兜底反复触发。
  useEffect(
    () => () => {
      const last = draftRef.current;
      if (last !== null) saveTask(last.task, last.answers);
    },
    [],
  );

  if (sampleQueue === null || sampleQueue.length === 0) {
    return (
      <section className="mt-2 rounded-xl border border-border bg-card p-8 text-center shadow-(--sh-1)">
        <h2 className="text-t-xl font-medium text-text-1">人工样本尚未生成</h2>
        <p className="mt-2 text-t-sm text-n-500">开始评分后生成。</p>
      </section>
    );
  }

  const position = task === null ? -1 : filtered.indexOf(task);
  const done = (entry: (typeof tasks)[number]): boolean =>
    doneMap.has(taskKey(entry.item, entry.batch));
  const currentDone = task !== null && isComplete(batch.config.dimensions, answers);
  const undone = filtered.filter((entry) => !done(entry));
  const finished = filtered.filter((entry) => done(entry));

  return (
    <div className="mt-2 flex h-full min-h-0 gap-0" data-testid="human-dim-view">
      {/* 左列：任务队列（盲化——只写「维度打分_N」，不带文件名与批次） */}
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
              <TaskRow
                key={taskKey(entry.item, entry.batch)}
                index={index}
                entry={entry}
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
              <TaskRow
                key={taskKey(entry.item, entry.batch)}
                index={index}
                entry={entry}
                active={index === selected}
                done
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
            {task === null ? "未选择任务" : `维度打分_${task.item}`}
          </span>
          {task !== null && (
            <span
              className={cn("text-t-sm", currentDone ? "text-ok-ink" : "text-n-500")}
            >
              {currentDone ? "已完成 · 已自动保存" : "填写中 · 已自动保存"}
            </span>
          )}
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
            <div className="flex min-h-0 flex-1 gap-0 overflow-hidden">
              {/* 左：参照 / 当前候选 caption 对照（盲化标签） */}
              <div className="flex w-[280px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-border p-3">
                {benchmarkSeq !== null && <CaptionBox label="参照" text={reference} />}
                <CaptionBox label={`候选 ${task.slot}`} text={candidateText} />
              </div>
              {/* 右：维度打分面板 */}
              <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
                {batch.config.dimensions.map((dimension) => (
                  <div key={dimension.name} className="flex items-start gap-3">
                    <span className="w-[76px] shrink-0 pt-1 text-t-sm text-text-2">
                      {dimension.name}
                    </span>
                    {dimension.kind === "binary" ? (
                      <div
                        className="flex gap-2"
                        role="radiogroup"
                        aria-label={dimension.name}
                      >
                        {(["有", "无"] as const).map((value) => (
                          <GradeButton
                            key={value}
                            label={value === "有" ? "有编造" : "无编造"}
                            selected={answers.scores[dimension.name] === value}
                            onClick={() =>
                              setAnswers((prev) => ({
                                ...prev,
                                scores: { ...prev.scores, [dimension.name]: value },
                              }))
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div
                        className="flex gap-2"
                        role="radiogroup"
                        aria-label={dimension.name}
                      >
                        {[1, 2, 3, 4, 5].map((value) => (
                          <GradeButton
                            key={value}
                            label={String(value)}
                            selected={answers.scores[dimension.name] === value}
                            onClick={() =>
                              setAnswers((prev) => ({
                                ...prev,
                                scores: { ...prev.scores, [dimension.name]: value },
                              }))
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div className="flex flex-col gap-1">
                  <label htmlFor="eval-manual-reason" className="text-t-sm text-text-2">
                    理由
                  </label>
                  <textarea
                    id="eval-manual-reason"
                    className="min-h-[88px] rounded-md border border-input bg-card p-2 text-t-sm text-text-2"
                    placeholder="为什么给这个分？低分必填，高分选填"
                    value={answers.reason}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setAnswers((prev) => ({ ...prev, reason: value }));
                    }}
                  />
                  <span className="text-t-xs text-n-500">
                    低分必填，高分选填；图里没有的内容写进描述＝编造。
                  </span>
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

function TaskRow({
  index,
  entry,
  active,
  done,
  onSelect,
}: {
  index: number;
  entry: { item: string; batch: number; slot: number };
  active: boolean;
  done?: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <button
      type="button"
      aria-current={active || undefined}
      className={cn(
        "flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-t-sm hover:bg-accent",
        active && "bg-accent font-medium text-text-1",
      )}
      onClick={() => onSelect(index)}
    >
      <span className="min-w-0 flex-1 truncate text-text-2">
        维度打分_{entry.item} · 候选 {entry.slot}
      </span>
    </button>
  );
}

function CaptionBox({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="flex flex-1 flex-col gap-1 rounded-lg border border-border bg-card p-2">
      <span className="text-t-xs font-medium text-n-500">{label}</span>
      <p className="min-h-0 flex-1 overflow-y-auto text-t-sm leading-(--lh-loose) text-text-2">
        {text === null ? "正在读取…" : text}
      </p>
    </div>
  );
}

function GradeButton({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "h-(--h-sm) min-w-[30px] rounded-md border px-2 text-t-sm",
        selected
          ? "border-primary/30 bg-primary/10 font-medium text-primary"
          : "border-input bg-card text-text-3 hover:bg-accent",
      )}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
