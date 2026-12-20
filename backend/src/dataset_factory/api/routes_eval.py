"""eval 域端点：工作目录直挂 .dsf/eval/ 的极简评测 API（8 个端点，零批次、零快照）。

``eval_router``（``/api/workdirs/{wid}/eval``）：
- ``GET /config``、``PUT /config``：读写当前工作目录评测配置（未配置返回默认值）。
- ``POST /run``（受理 202）、``GET /run``（轮询）、``POST /run/stop``（协作停止）。
- ``GET /summary``：实时零快照汇总（候选聚合指标 + 逐条素材明细）。
- ``PUT /manual-scores``：追加/覆盖单条人工维度或两两对比打分。
- ``DELETE /results``：按 ``source=ai|human|all`` 清空历史打分记录。
"""

from __future__ import annotations

import logging
import threading
from dataclasses import asdict
from typing import Literal, cast

from fastapi import APIRouter, Query, Request

from ..eval import (
    DimensionScoreRecord,
    DimensionSpec,
    EvalConfig,
    EvalRunner,
    EvalRunNotActiveError,
    EvalRunOccupiedError,
    EvalRunStatus,
    EvalStore,
    EvalSummary,
    PairwiseScoreRecord,
    clear_eval_results,
    read_eval_config,
    read_eval_run_status,
    record_item_review,
    record_manual_score,
    save_eval_config,
    summarize_eval,
    validate_config,
)
from .deps import workdir_root
from .schemas import (
    CandidateSummaryView,
    EvalClearResultView,
    EvalConfigPayload,
    EvalDimensionPayload,
    EvalItemSummaryView,
    EvalRunRequest,
    EvalRunStatusView,
    EvalSummaryView,
    ItemDimensionScoreView,
    ItemPairwiseScoreView,
    ItemReviewRequest,
    ItemReviewView,
    ManualScoreRequest,
    ManualScoreView,
    Problem,
)

logger = logging.getLogger(__name__)

eval_router = APIRouter(prefix="/api/workdirs/{wid}/eval", tags=["评测"])


def _config_to_payload(config: EvalConfig) -> EvalConfigPayload:
    """域配置对象 → HTTP 响应模型。"""
    return EvalConfigPayload(
        candidates=list(config.candidates),
        judge_strategy_id=config.judge_strategy_id,
        mode=config.mode,
        dimensions=[
            EvalDimensionPayload(name=d.name, kind=d.kind) for d in config.dimensions
        ],
        low_score_threshold=config.low_score_threshold,
    )


def _config_from_payload(payload: EvalConfigPayload) -> EvalConfig:
    """HTTP 请求模型 → 域配置对象。"""
    return EvalConfig(
        candidates=list(payload.candidates),
        judge_strategy_id=payload.judge_strategy_id,
        mode=payload.mode,
        dimensions=[
            DimensionSpec(name=d.name, kind=d.kind) for d in payload.dimensions
        ],
        low_score_threshold=payload.low_score_threshold,
    )


def _run_status_to_view(status: EvalRunStatus) -> EvalRunStatusView:
    """域运行状态 → HTTP 响应模型。"""
    return EvalRunStatusView(
        status=status.status,
        total=status.total,
        done=status.done,
        failed=status.failed,
        started_at=status.started_at,
        finished_at=status.finished_at,
        error=status.error,
    )


def _summary_to_view(summary: EvalSummary) -> EvalSummaryView:
    """实时汇总对象 → HTTP 响应模型。"""
    return EvalSummaryView(
        config=_config_to_payload(summary.config),
        run=_run_status_to_view(summary.run),
        candidate_summaries=[
            CandidateSummaryView(**asdict(item)) for item in summary.candidate_summaries
        ],
        items=[
            EvalItemSummaryView(
                item=row.item,
                name=row.name,
                media=row.media,
                captions={str(seq): caption for seq, caption in row.captions.items()},
                ai_dimensions={
                    str(seq): ItemDimensionScoreView(
                        scores=dict(rec.scores),
                        reason=rec.reason,
                        updated_at=rec.updated_at,
                    )
                    for seq, rec in row.ai_dimensions.items()
                },
                human_dimensions={
                    str(seq): ItemDimensionScoreView(
                        scores=dict(rec.scores),
                        reason=rec.reason,
                        updated_at=rec.updated_at,
                    )
                    for seq, rec in row.human_dimensions.items()
                },
                ai_pairwise=[
                    ItemPairwiseScoreView(
                        pair_a=p.pair_a,
                        pair_b=p.pair_b,
                        winner=p.winner,
                        reason=p.reason,
                        updated_at=p.updated_at,
                    )
                    for p in row.ai_pairwise
                ],
                human_pairwise=[
                    ItemPairwiseScoreView(
                        pair_a=p.pair_a,
                        pair_b=p.pair_b,
                        winner=p.winner,
                        reason=p.reason,
                        updated_at=p.updated_at,
                    )
                    for p in row.human_pairwise
                ],
                reviewed=row.reviewed,
                adopted_seq=row.adopted_seq,
                note=row.note,
                low_score=row.low_score,
            )
            for row in summary.items
        ],
        reviewed_count=summary.reviewed_count,
        low_score_count=summary.low_score_count,
        pending_review_count=summary.pending_review_count,
        adopted_count=summary.adopted_count,
    )


def _record_to_view(
    record: DimensionScoreRecord | PairwiseScoreRecord,
) -> ManualScoreView:
    """写入后的打分记录 → HTTP 响应模型。"""
    if isinstance(record, DimensionScoreRecord):
        return ManualScoreView(
            kind="dimension",
            source=record.source,
            item=record.item,
            batch_seq=record.batch_seq,
            scores=dict(record.scores),
            reason=record.reason,
            updated_at=record.updated_at,
        )
    return ManualScoreView(
        kind="pairwise",
        source=record.source,
        item=record.item,
        pair_a=record.pair_a,
        pair_b=record.pair_b,
        winner=record.winner,
        reason=record.reason,
        updated_at=record.updated_at,
    )


def _eval_registry(
    request: Request,
) -> tuple[dict[str, threading.Event], threading.Lock]:
    """取出本进程评测运行注册表（wid -> stop_event）及其互斥锁。"""
    registry = cast(dict[str, threading.Event], request.app.state.eval_run_registry)
    guard = cast(threading.Lock, request.app.state.eval_run_registry_guard)
    return registry, guard


@eval_router.get(
    "/config",
    response_model=EvalConfigPayload,
    responses={404: {"model": Problem}, 409: {"model": Problem}},
)
def get_eval_config(wid: str) -> EvalConfigPayload:
    """读取当前工作目录的评测配置（未配置过时返回默认配置）。"""
    workdir = workdir_root(wid)
    return _config_to_payload(read_eval_config(workdir))


@eval_router.put(
    "/config",
    response_model=EvalConfigPayload,
    responses={
        400: {"model": Problem},
        404: {"model": Problem},
        409: {"model": Problem},
    },
)
def put_eval_config(wid: str, body: EvalConfigPayload) -> EvalConfigPayload:
    """全量保存当前工作目录的评测配置（有运行锁占用时返回 409）。"""
    workdir = workdir_root(wid)
    saved = save_eval_config(workdir, _config_from_payload(body))
    return _config_to_payload(saved)


@eval_router.post(
    "/run",
    status_code=202,
    response_model=EvalRunStatusView,
    responses={
        400: {"model": Problem},
        404: {"model": Problem},
        409: {"model": Problem},
    },
)
def start_eval_run(
    wid: str,
    request: Request,
    body: EvalRunRequest | None = None,
) -> EvalRunStatusView:
    """启动 AI 裁判评测（后台线程执行；抢到运行锁后再返回 202，冲突即刻 409）。"""
    workdir = workdir_root(wid)
    config = read_eval_config(workdir)
    validate_config(config, workdir, require_judge=True)

    force = body.force if body is not None else False
    registry, guard = _eval_registry(request)
    stop_event = threading.Event()
    ready = threading.Event()
    startup_error: list[BaseException] = []

    with guard:
        if wid in registry:
            raise EvalRunOccupiedError(
                "当前工作目录已有评测运行在进行中，请等待完成或先停止。",
                occupier=None,
            )
        registry[wid] = stop_event

    def _on_lock_acquired() -> None:
        ready.set()

    def _worker() -> None:
        try:
            runner = EvalRunner(
                workdir,
                stop_event=stop_event,
                on_lock_acquired=_on_lock_acquired,
            )
            runner.run(force=force)
        except BaseException as exc:
            if not ready.is_set():
                startup_error.append(exc)
                ready.set()
            else:
                logger.exception("后台评测运行异常终止：%s", workdir)
        finally:
            if not ready.is_set():
                ready.set()
            with guard:
                if registry.get(wid) is stop_event:
                    registry.pop(wid, None)

    thread = threading.Thread(target=_worker, name=f"eval-run-{wid}", daemon=True)
    thread.start()
    ready.wait(timeout=10.0)

    if startup_error:
        raise startup_error[0]

    return _run_status_to_view(read_eval_run_status(workdir))


@eval_router.get(
    "/run",
    response_model=EvalRunStatusView,
    responses={404: {"model": Problem}, 409: {"model": Problem}},
)
def get_eval_run(wid: str) -> EvalRunStatusView:
    """查询当前评测运行状态（供前端轮询；孤儿 running 状态自动自愈为 interrupted）。"""
    workdir = workdir_root(wid)
    return _run_status_to_view(read_eval_run_status(workdir))


@eval_router.post(
    "/run/stop",
    status_code=202,
    response_model=EvalRunStatusView,
    responses={404: {"model": Problem}, 409: {"model": Problem}},
)
def stop_eval_run(wid: str, request: Request) -> EvalRunStatusView:
    """请求停止本进程中正在进行的评测运行（跨进程占用返回 409，无运行返回 404）。"""
    workdir = workdir_root(wid)
    registry, guard = _eval_registry(request)
    with guard:
        stop_event = registry.get(wid)
    if stop_event is not None:
        stop_event.set()
        return _run_status_to_view(read_eval_run_status(workdir))

    locked, occupier = EvalStore(workdir, ensure_dir=False).is_run_locked()
    if locked:
        raise EvalRunOccupiedError(
            "该评测运行由其他进程（如 CLI）启动，当前 HTTP 服务无法直接停止，请在启动端按 Ctrl-C 中止。",
            occupier=occupier,
        )
    raise EvalRunNotActiveError("当前工作目录没有进行中的评测运行。")


@eval_router.get(
    "/summary",
    response_model=EvalSummaryView,
    responses={404: {"model": Problem}, 409: {"model": Problem}},
)
def get_eval_summary(wid: str) -> EvalSummaryView:
    """实时计算并返回当前工作目录的评测汇总（零快照）。"""
    workdir = workdir_root(wid)
    return _summary_to_view(summarize_eval(workdir))


@eval_router.put(
    "/manual-scores",
    response_model=ManualScoreView,
    responses={
        400: {"model": Problem},
        404: {"model": Problem},
        409: {"model": Problem},
    },
)
def put_manual_score(wid: str, body: ManualScoreRequest) -> ManualScoreView:
    """写入或覆盖单条人工打分（与 AI 后台跑批并行安全）。"""
    workdir = workdir_root(wid)
    saved = record_manual_score(
        workdir,
        kind=body.kind,
        item=body.item,
        batch_seq=body.batch_seq,
        scores=body.scores,
        pair_a=body.pair_a,
        pair_b=body.pair_b,
        winner=body.winner,
        reason=body.reason,
    )
    return _record_to_view(saved)


@eval_router.put(
    "/reviews",
    response_model=ItemReviewView,
    responses={
        400: {"model": Problem},
        404: {"model": Problem},
        409: {"model": Problem},
    },
)
def put_item_review(wid: str, body: ItemReviewRequest) -> ItemReviewView:
    """写入或更新单条素材的复查状态、采用批次与备注。"""
    workdir = workdir_root(wid)
    saved = record_item_review(
        workdir,
        item=body.item,
        reviewed=body.reviewed,
        adopted_seq=body.adopted_seq,
        clear_adopted=body.clear_adopted,
        note=body.note,
    )
    return ItemReviewView(
        item=saved.item,
        reviewed=saved.reviewed,
        adopted_seq=saved.adopted_seq,
        note=saved.note,
        updated_at=saved.updated_at,
    )


@eval_router.delete(
    "/results",
    response_model=EvalClearResultView,
    responses={
        400: {"model": Problem},
        404: {"model": Problem},
        409: {"model": Problem},
    },
)
def delete_eval_results(
    wid: str,
    source: Literal["ai", "human", "all"] = Query(
        default="all",
        description="清空范围：ai / human / all",
    ),
) -> EvalClearResultView:
    """按来源清空历史评测打分记录（有运行锁占用时返回 409）。"""
    workdir = workdir_root(wid)
    removed = clear_eval_results(workdir, source)
    return EvalClearResultView(source=source, removed=removed)
