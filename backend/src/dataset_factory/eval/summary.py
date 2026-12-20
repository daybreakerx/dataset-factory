"""零快照实时评测汇总：直接读取 config.json + scores.jsonl + run.json 与工作目录素材计算。"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from ..strategies.batches import list_batches
from ..workdir import media_kind, product_filename, product_has_content, scan_assets
from .config import KIND_BINARY, KIND_SCORE5, DimensionSpec, EvalConfig
from .store import (
    DimensionScoreRecord,
    EvalRunStatus,
    EvalStore,
    PairwiseScoreRecord,
    ScoreValue,
    WinnerChoice,
)

__all__ = [
    "CandidateSummary",
    "EvalItemSummary",
    "EvalSummary",
    "ItemDimensionScore",
    "ItemPairwiseScore",
    "summarize_eval",
]


@dataclass(frozen=True)
class CandidateSummary:
    """单个候选批次的实时聚合指标（AI 与人工严格分离，score5 与 binary 不混算）。"""

    batch_seq: int
    batch_name: str
    ai_dimension_avgs: dict[str, float]
    human_dimension_avgs: dict[str, float]
    ai_overall_avg: float | None
    human_overall_avg: float | None
    ai_wins: int
    ai_losses: int
    ai_ties: int
    ai_win_rate: float | None
    human_wins: int
    human_losses: int
    human_ties: int
    human_win_rate: float | None
    ai_scored_items: int
    human_scored_items: int
    total_items: int


@dataclass(frozen=True)
class ItemDimensionScore:
    """单条素材在某批次下的维度打分详情。"""

    scores: dict[str, ScoreValue]
    reason: str
    updated_at: str


@dataclass(frozen=True)
class ItemPairwiseScore:
    """单条素材的一组两两对比结果（规范序 pair_a < pair_b）。"""

    pair_a: int
    pair_b: int
    winner: WinnerChoice
    reason: str
    updated_at: str


@dataclass(frozen=True)
class EvalItemSummary:
    """单条可评测素材的实时摘要与打分明细。"""

    item: str
    name: str
    media: str
    captions: dict[int, str | None]
    ai_dimensions: dict[int, ItemDimensionScore]
    human_dimensions: dict[int, ItemDimensionScore]
    ai_pairwise: list[ItemPairwiseScore]
    human_pairwise: list[ItemPairwiseScore]
    reviewed: bool = False
    adopted_seq: int | None = None
    note: str = ""
    low_score: bool = False


@dataclass(frozen=True)
class EvalSummary:
    """工作目录的完整实时评测汇总（零快照）。"""

    config: EvalConfig
    run: EvalRunStatus
    candidate_summaries: list[CandidateSummary]
    items: list[EvalItemSummary]
    reviewed_count: int = 0
    low_score_count: int = 0
    pending_review_count: int = 0
    adopted_count: int = 0


def _project_scores(
    raw_scores: dict[str, ScoreValue], dim_specs: dict[str, DimensionSpec]
) -> dict[str, ScoreValue]:
    """读时投影：仅保留当前配置中存在且值类型与当前维度 kind 一致的分值。"""
    projected: dict[str, ScoreValue] = {}
    for name, spec in dim_specs.items():
        if name not in raw_scores:
            continue
        val = raw_scores[name]
        if (spec.kind == KIND_BINARY and isinstance(val, bool)) or (
            spec.kind == KIND_SCORE5 and not isinstance(val, bool)
        ):
            projected[name] = val
    return projected


def _compute_dim_avgs(
    records: list[DimensionScoreRecord], dimensions: list[DimensionSpec]
) -> tuple[dict[str, float], float | None]:
    buckets: dict[str, list[float]] = {dim.name: [] for dim in dimensions}
    dim_specs = {dim.name: dim for dim in dimensions}
    for rec in records:
        for name, val in _project_scores(rec.scores, dim_specs).items():
            buckets[name].append(
                float(int(val)) if isinstance(val, bool) else float(val)
            )
    avgs: dict[str, float] = {}
    score5_values: list[float] = []
    for dim in dimensions:
        vals = buckets[dim.name]
        if not vals:
            continue
        avgs[dim.name] = round(sum(vals) / len(vals), 4)
        if dim.kind == KIND_SCORE5:
            score5_values.extend(vals)
    overall = (
        round(sum(score5_values) / len(score5_values), 4) if score5_values else None
    )
    return avgs, overall


def _compute_pairwise_stats(
    records: list[PairwiseScoreRecord], seq: int
) -> tuple[int, int, int, float | None]:
    wins = losses = ties = 0
    for rec in records:
        if rec.pair_a == seq:
            wins += rec.winner == "a"
            losses += rec.winner == "b"
            ties += rec.winner == "tie"
        elif rec.pair_b == seq:
            wins += rec.winner == "b"
            losses += rec.winner == "a"
            ties += rec.winner == "tie"
    total = wins + losses + ties
    return wins, losses, ties, (round(wins / total, 4) if total > 0 else None)


def _is_item_low_score(
    ai_dims: dict[int, ItemDimensionScore],
    human_dims: dict[int, ItemDimensionScore],
    threshold: float,
) -> bool:
    """判定单条素材是否低于低分线（任一候选的 score5 均分 < threshold 或任一 binary 为 False）。"""
    for dim_map in (ai_dims, human_dims):
        for view in dim_map.values():
            score5_vals: list[int] = []
            for val in view.scores.values():
                if isinstance(val, bool):
                    if not val:
                        return True
                else:
                    score5_vals.append(val)
            if score5_vals and (sum(score5_vals) / len(score5_vals)) < threshold:
                return True
    return False


def summarize_eval(workdir: Path) -> EvalSummary:
    """实时读取工作目录配置、打分日志、运行状态与素材产物，计算完整汇总。"""
    store = EvalStore(workdir, ensure_dir=False)
    config = store.read_config()
    run = store.read_run_status()
    dim_map, pair_map = store.read_scores()
    reviews = store.read_reviews()

    batch_names = {entry.seq: entry.name for entry in list_batches(workdir)}
    candidates = list(config.candidates)
    candidate_set = set(candidates)
    dim_specs = {dim.name: dim for dim in config.dimensions}

    assets = scan_assets(workdir)
    asset_items = set(assets.keys())
    total_items = len(assets)

    ai_dims_by_seq: dict[int, list[DimensionScoreRecord]] = {s: [] for s in candidates}
    human_dims_by_seq: dict[int, list[DimensionScoreRecord]] = {
        s: [] for s in candidates
    }
    ai_pairs_valid: list[PairwiseScoreRecord] = []
    human_pairs_valid: list[PairwiseScoreRecord] = []
    ai_items_by_seq: dict[int, set[str]] = {s: set() for s in candidates}
    human_items_by_seq: dict[int, set[str]] = {s: set() for s in candidates}
    item_ai_dims: dict[str, dict[int, ItemDimensionScore]] = {}
    item_human_dims: dict[str, dict[int, ItemDimensionScore]] = {}
    item_ai_pairs: dict[str, list[ItemPairwiseScore]] = {}
    item_human_pairs: dict[str, list[ItemPairwiseScore]] = {}

    for rec in dim_map.values():
        if rec.item not in asset_items or rec.batch_seq not in candidate_set:
            continue
        projected = _project_scores(rec.scores, dim_specs)
        if not projected:
            continue
        view = ItemDimensionScore(
            scores=projected, reason=rec.reason, updated_at=rec.updated_at
        )
        if rec.source == "ai":
            ai_dims_by_seq[rec.batch_seq].append(rec)
            ai_items_by_seq[rec.batch_seq].add(rec.item)
            item_ai_dims.setdefault(rec.item, {})[rec.batch_seq] = view
        else:
            human_dims_by_seq[rec.batch_seq].append(rec)
            human_items_by_seq[rec.batch_seq].add(rec.item)
            item_human_dims.setdefault(rec.item, {})[rec.batch_seq] = view

    for rec in pair_map.values():
        if (
            rec.item not in asset_items
            or rec.pair_a not in candidate_set
            or rec.pair_b not in candidate_set
        ):
            continue
        pair_view = ItemPairwiseScore(
            pair_a=rec.pair_a,
            pair_b=rec.pair_b,
            winner=rec.winner,
            reason=rec.reason,
            updated_at=rec.updated_at,
        )
        if rec.source == "ai":
            ai_pairs_valid.append(rec)
            ai_items_by_seq[rec.pair_a].add(rec.item)
            ai_items_by_seq[rec.pair_b].add(rec.item)
            item_ai_pairs.setdefault(rec.item, []).append(pair_view)
        else:
            human_pairs_valid.append(rec)
            human_items_by_seq[rec.pair_a].add(rec.item)
            human_items_by_seq[rec.pair_b].add(rec.item)
            item_human_pairs.setdefault(rec.item, []).append(pair_view)

    candidate_summaries: list[CandidateSummary] = []
    for seq in candidates:
        ai_avgs, ai_overall = _compute_dim_avgs(ai_dims_by_seq[seq], config.dimensions)
        hu_avgs, hu_overall = _compute_dim_avgs(
            human_dims_by_seq[seq], config.dimensions
        )
        ai_w, ai_l, ai_t, ai_wr = _compute_pairwise_stats(ai_pairs_valid, seq)
        hu_w, hu_l, hu_t, hu_wr = _compute_pairwise_stats(human_pairs_valid, seq)
        candidate_summaries.append(
            CandidateSummary(
                batch_seq=seq,
                batch_name=batch_names.get(seq, f"s{seq}"),
                ai_dimension_avgs=ai_avgs,
                human_dimension_avgs=hu_avgs,
                ai_overall_avg=ai_overall,
                human_overall_avg=hu_overall,
                ai_wins=ai_w,
                ai_losses=ai_l,
                ai_ties=ai_t,
                ai_win_rate=ai_wr,
                human_wins=hu_w,
                human_losses=hu_l,
                human_ties=hu_t,
                human_win_rate=hu_wr,
                ai_scored_items=len(ai_items_by_seq[seq]),
                human_scored_items=len(human_items_by_seq[seq]),
                total_items=total_items,
            )
        )

    items: list[EvalItemSummary] = []
    reviewed_count = 0
    low_score_count = 0
    pending_review_count = 0
    adopted_count = 0
    for item, asset_path in sorted(assets.items()):
        captions = {
            seq: (
                (workdir / product_filename(seq, item))
                .read_text(encoding="utf-8")
                .strip()
                if product_has_content(workdir / product_filename(seq, item))
                else None
            )
            for seq in candidates
        }
        ai_dims = item_ai_dims.get(item, {})
        human_dims = item_human_dims.get(item, {})
        review = reviews.get(item)
        reviewed = review.reviewed if review is not None else False
        adopted_seq = review.adopted_seq if review is not None else None
        note = review.note if review is not None else ""
        low_score = _is_item_low_score(ai_dims, human_dims, config.low_score_threshold)
        if reviewed:
            reviewed_count += 1
        if low_score:
            low_score_count += 1
            if not reviewed:
                pending_review_count += 1
        if adopted_seq is not None:
            adopted_count += 1
        items.append(
            EvalItemSummary(
                item=item,
                name=asset_path.name,
                media=media_kind(asset_path.name),
                captions=captions,
                ai_dimensions=ai_dims,
                human_dimensions=human_dims,
                ai_pairwise=sorted(
                    item_ai_pairs.get(item, []), key=lambda p: (p.pair_a, p.pair_b)
                ),
                human_pairwise=sorted(
                    item_human_pairs.get(item, []), key=lambda p: (p.pair_a, p.pair_b)
                ),
                reviewed=reviewed,
                adopted_seq=adopted_seq,
                note=note,
                low_score=low_score,
            )
        )

    return EvalSummary(
        config=config,
        run=run,
        candidate_summaries=candidate_summaries,
        items=items,
        reviewed_count=reviewed_count,
        low_score_count=low_score_count,
        pending_review_count=pending_review_count,
        adopted_count=adopted_count,
    )
