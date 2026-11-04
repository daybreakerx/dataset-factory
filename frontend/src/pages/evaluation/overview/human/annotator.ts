/**
 * 人工打分侧的纯逻辑：标注者本地身份、候选盲化序（每素材确定性重排——同素材
 * 每次进入同一顺序、跨素材互不相同）、维度任务完成判定。
 */
import { readStoredString } from "../../../../lib/ui-storage";

/** 标注者本地身份键（首次生成、跨会话稳定；评分记录带标注者身份、可匿名）。 */
export const ANNOTATOR_KEY = "dsf-eval-annotator";

/** 取本地标注者标识；没有则生成一个（annotator-XXXX 形式）并落盘。 */
export function annotatorId(): string {
  const existing = readStoredString(ANNOTATOR_KEY);
  if (existing !== null) return existing;
  const generated = `annotator-${Math.random().toString(36).slice(2, 6)}`;
  try {
    localStorage.setItem(ANNOTATOR_KEY, JSON.stringify(generated));
  } catch {
    // 落盘失败不拦打分（本轮会话内存态继续用）。
  }
  return generated;
}

/** 稳定字符串哈希（xmur3 简化版，只做洗牌种子）。 */
function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 候选盲化序：以素材主干为种子的确定性洗牌——同素材每次进入同一顺序（刷新
 * 不跳变），跨素材互不相同；序号只是当条位置（界面不显批次号／模型名）。
 */
export function blindOrder<T>(item: string, entries: readonly T[]): T[] {
  const indexed = entries.map((entry, index) => ({ entry, index }));
  // 种子化 Fisher–Yates：同一 seed 在 JS 环境下确定可复现。
  let state = seedOf(item) || 1;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const a = indexed[i];
    const b = indexed[j];
    if (a !== undefined && b !== undefined) {
      indexed[i] = b;
      indexed[j] = a;
    }
  }
  return indexed.map(({ entry }) => entry);
}

/** 一条维度任务（一个素材 × 一个候选）。 */
export interface DimensionTask {
  item: string;
  /** 被测批次序号（真身——只在提交时用，界面盲化）。 */
  batch: number;
  /** 当条盲化序号（1 起）。 */
  slot: number;
}

/** 题单条目（素材 × 该素材有产物的被测候选）→ 任务队列（每素材独立盲化）。 */
export function dimensionTasks(
  queue: readonly { item: string; candidates: readonly number[] }[],
): DimensionTask[] {
  const tasks: DimensionTask[] = [];
  for (const entry of queue) {
    const ordered = blindOrder(entry.item, [...entry.candidates]);
    ordered.forEach((batch, slotIndex) => {
      tasks.push({ item: entry.item, batch, slot: slotIndex + 1 });
    });
  }
  return tasks;
}

export interface DimensionAnswers {
  /** 维度名 → 1–5（score5）／「有」「无」（binary）。 */
  scores: Record<string, number | string>;
  reason: string;
}

/**
 * 完成判定（既定口径）：全部维度有值 ∧ 低分（任一 score5 ≤2）必填理由。
 * binary「无幻觉＝有」不算低分（其风险由理由选填承担）。
 */
export function isComplete(
  dimensions: readonly { name: string; kind: "score5" | "binary" }[],
  answers: DimensionAnswers,
): boolean {
  for (const dimension of dimensions) {
    if (!(dimension.name in answers.scores)) return false;
  }
  const lowScored = dimensions.some(
    (dimension) =>
      dimension.kind === "score5" &&
      typeof answers.scores[dimension.name] === "number" &&
      (answers.scores[dimension.name] as number) <= 2,
  );
  if (lowScored && answers.reason.trim() === "") return false;
  return true;
}

/** 一条对比任务（同一素材的一对候选；A/B＝盲化序里的前后位）。 */
export interface PairTask {
  item: string;
  /** A 侧被测批次序号（真身——只在提交时用，界面盲化为「候选 A」）。 */
  aBatch: number;
  bBatch: number;
  /** A/B 的盲化槽号（1 起）。 */
  aSlot: number;
  bSlot: number;
}

/**
 * 题单条目 → 对比任务队列：每素材取**池成员**（有产物候选＋该题有产物的基准）
 * 盲化序的全部两两组合（C(k,2)）——与 judge 对战池同集（humanTotals 同口径、
 * 人机一致率按同题比对），A/B 位次由同素材的确定性盲化序决定（刷新不跳变）。
 */
export function pairTasks(
  queue: readonly { item: string; candidates: readonly number[] }[],
  benchmark: { seq: number; done: ReadonlySet<string> } | null,
): PairTask[] {
  const tasks: PairTask[] = [];
  for (const entry of queue) {
    const pool = [...entry.candidates];
    if (benchmark !== null && benchmark.done.has(entry.item)) pool.push(benchmark.seq);
    const ordered = blindOrder(entry.item, pool);
    for (let i = 0; i < ordered.length; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const aBatch = ordered[i];
        const bBatch = ordered[j];
        if (aBatch !== undefined && bBatch !== undefined) {
          tasks.push({ item: entry.item, aBatch, bBatch, aSlot: i + 1, bSlot: j + 1 });
        }
      }
    }
  }
  return tasks;
}

/** 对比任务键：素材 × 无序批次对（a<b 归一——两侧存的记录都能对上）。 */
export function pairKey(item: string, one: number, other: number): string {
  const [lo, hi] = one < other ? [one, other] : [other, one];
  return `${item}::${lo}::${hi}`;
}

export interface PairAnswers {
  /** 判定结果（相对 A 侧）：A / B / tie。 */
  winner: "A" | "B" | "tie" | null;
  reason: string;
}

/**
 * 对比任务完成判定：选了判定即完成（对比侧无低分必填概念，理由选填——与
 * 「人工每条约 3–5 分钟」的成本口径一致）。
 */
export function isPairComplete(answers: PairAnswers): boolean {
  return answers.winner !== null;
}

/**
 * 把落库记录的判定（相对记录的 a/b 位）换算成当前任务 A 位视角：记录的 A 侧
 * 与任务 A 侧同批则原样，反侧则翻 A↔B（tie 不变）。
 */
export function winnerFromRecord(
  record: { a_batch?: number | null; b_batch?: number | null; winner?: string | null },
  task: PairTask,
): "A" | "B" | "tie" | null {
  if (record.winner !== "A" && record.winner !== "B" && record.winner !== "tie") {
    return null;
  }
  if (record.winner === "tie") return "tie";
  return record.a_batch === task.aBatch
    ? record.winner
    : record.winner === "A"
      ? "B"
      : "A";
}
