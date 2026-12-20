"""单裁判 AI 自动评测执行器：持锁、增量/全量计划、逐条调用、写 scores.jsonl 与 run.json。"""

from __future__ import annotations

import logging
import random
import threading
from collections.abc import Callable
from dataclasses import dataclass
from itertools import combinations
from pathlib import Path
from typing import cast

from .._clock import now_iso
from ..llm import (
    VIDEO_MIME_BY_SUFFIX,
    Completer,
    EndpointConfig,
    ImagePart,
    LLMConnectionError,
    LLMError,
    LLMRateLimitError,
    LLMServerError,
    LLMTimeoutError,
    VideoPart,
    build_completer,
    read_config,
)
from ..strategies import StrategyNotFoundError, missing_refs
from ..strategies.snapshot import build_snapshot
from ..strategies.store import get_strategy
from ..workdir import product_filename, product_has_content, scan_assets
from .config import (
    KIND_BINARY,
    KIND_SCORE5,
    MODE_BOTH,
    MODE_DIMENSION,
    MODE_PAIRWISE,
    DimensionSpec,
    EvalConfig,
    validate_config,
)
from .errors import EvalConfigError, EvalJudgeFormatError
from .judge import (
    JudgeCaller,
    build_dimension_messages,
    build_pairwise_messages,
    dimension_response_schema,
    pairwise_response_schema,
    parse_dimension_output,
    parse_pairwise_output,
)
from .store import (
    RUN_STATUS_COMPLETED,
    RUN_STATUS_FAILED,
    RUN_STATUS_INTERRUPTED,
    RUN_STATUS_RUNNING,
    DimensionScoreRecord,
    EvalRunStatus,
    EvalStore,
    PairwiseScoreRecord,
    WinnerChoice,
)

__all__ = ["EvalRunner"]

logger = logging.getLogger(__name__)
_MAX_AUTO_ATTEMPTS = 4
_BACKOFF_BASE_SECONDS = 0.5
_TRANSIENT_ERRORS = (
    LLMConnectionError,
    LLMRateLimitError,
    LLMServerError,
    LLMTimeoutError,
)
CompleterFactory = Callable[[EndpointConfig], Completer]


@dataclass(frozen=True)
class _JudgeRuntime:
    prompt_body: str
    skill_texts: list[str]
    caller: JudgeCaller


@dataclass(frozen=True)
class _DimTask:
    item: str
    asset_path: Path
    batch_seq: int
    caption: str


@dataclass(frozen=True)
class _PairTask:
    item: str
    asset_path: Path
    pair_a: int
    pair_b: int
    caption_a: str
    caption_b: str


def _build_media_part(asset_path: Path) -> ImagePart | VideoPart:
    data = asset_path.read_bytes()
    suffix = asset_path.suffix.lower()
    if suffix in VIDEO_MIME_BY_SUFFIX:
        return VideoPart(data, mime=VIDEO_MIME_BY_SUFFIX[suffix], fps=2, max_frames=16)
    return ImagePart(data)


def _record_covers_dimensions(
    record: DimensionScoreRecord, dimensions: list[DimensionSpec]
) -> bool:
    for dim in dimensions:
        if dim.name not in record.scores:
            return False
        val = record.scores[dim.name]
        if dim.kind == KIND_BINARY and not isinstance(val, bool):
            return False
        if dim.kind == KIND_SCORE5 and isinstance(val, bool):
            return False
    return True


class EvalRunner:
    """工作目录直挂的单裁判 AI 评测执行器。"""

    def __init__(
        self,
        workdir: Path,
        *,
        completer_factory: CompleterFactory | None = None,
        stop_event: threading.Event | None = None,
        on_progress: Callable[[EvalRunStatus], None] | None = None,
        on_lock_acquired: Callable[[], None] | None = None,
        seed: int | None = None,
    ) -> None:
        """初始化执行器；默认使用模块级 build_completer。"""
        self._workdir = workdir
        self._factory = completer_factory or build_completer
        self._stop_event = stop_event or threading.Event()
        self._on_progress = on_progress
        self._on_lock_acquired = on_lock_acquired
        self._rng = random.Random(seed)  # noqa: S311

    def request_stop(self) -> None:
        """协作请求停止当前运行。"""
        self._stop_event.set()

    def run(self, *, force: bool = False) -> EvalRunStatus:
        """同步执行 AI 自动评测，持 `.dsf/eval/run.lock` 并在结束时可靠释放。"""
        store = EvalStore(self._workdir, ensure_dir=True)
        config = store.read_config()
        validate_config(config, self._workdir, require_judge=True)
        run_lock = store.acquire_run_lock(operation="eval-run")
        try:
            store.write_run_status(
                EvalRunStatus(status=RUN_STATUS_RUNNING, started_at=now_iso())
            )
            if self._on_lock_acquired is not None:
                self._on_lock_acquired()
            return self._execute(store, config, force=force)
        finally:
            run_lock.release()

    def _resolve_judge(self, config: EvalConfig) -> _JudgeRuntime:
        judge_id = config.judge_strategy_id
        if not judge_id:
            raise EvalConfigError("启动 AI 自动评测前必须指定裁判策略。")
        try:
            strategy = get_strategy(judge_id)
        except StrategyNotFoundError as exc:
            raise EvalConfigError(
                f"裁判策略 {judge_id} 不在策略库中——请更新评测配置后重试。"
            ) from exc
        missing = missing_refs(strategy)
        if missing:
            raise EvalConfigError(
                f"裁判策略「{strategy.name}」引用不完整（{'、'.join(missing)}）。"
            )
        snapshot = build_snapshot(
            strategy.endpoint_id,
            strategy.prompt_body,
            strategy.skill_ids,
            built_at=now_iso(),
            prompt_id=strategy.id,
            prompt_name=strategy.name,
            source={"strategy_id": judge_id},
        ).to_json()
        prompt_obj = snapshot.get("prompt")
        prompt_body = (
            cast("str", cast("dict[str, object]", prompt_obj).get("body"))
            if isinstance(prompt_obj, dict)
            else ""
        )
        skill_texts = [
            cast("str", cast("dict[str, object]", blk).get("body"))
            for blk in cast("list[object]", snapshot.get("skills", []))
            if isinstance(blk, dict)
        ]
        return _JudgeRuntime(
            prompt_body=prompt_body,
            skill_texts=skill_texts,
            caller=JudgeCaller(self._factory(read_config(strategy.endpoint_id))),
        )

    def _plan_tasks(
        self, store: EvalStore, config: EvalConfig, *, force: bool
    ) -> list[_DimTask | _PairTask]:
        existing_dims, existing_pairs = ({}, {}) if force else store.read_scores()
        assets = scan_assets(self._workdir)
        tasks: list[_DimTask | _PairTask] = []
        candidates = sorted(set(config.candidates))

        for item, asset_path in sorted(assets.items()):
            captions: dict[int, str] = {}
            for seq in candidates:
                product_path = self._workdir / product_filename(seq, item)
                if product_has_content(product_path):
                    captions[seq] = product_path.read_text(encoding="utf-8").strip()

            if config.mode in (MODE_DIMENSION, MODE_BOTH):
                for seq in candidates:
                    caption = captions.get(seq)
                    if not caption:
                        continue
                    existing = existing_dims.get(("ai", item, seq))
                    if existing is not None and _record_covers_dimensions(
                        existing, config.dimensions
                    ):
                        continue
                    tasks.append(
                        _DimTask(
                            item=item,
                            asset_path=asset_path,
                            batch_seq=seq,
                            caption=caption,
                        )
                    )

            if config.mode in (MODE_PAIRWISE, MODE_BOTH):
                for pair_a, pair_b in combinations(candidates, 2):
                    cap_a, cap_b = captions.get(pair_a), captions.get(pair_b)
                    if (
                        not cap_a
                        or not cap_b
                        or ("ai", item, pair_a, pair_b) in existing_pairs
                    ):
                        continue
                    tasks.append(
                        _PairTask(
                            item=item,
                            asset_path=asset_path,
                            pair_a=pair_a,
                            pair_b=pair_b,
                            caption_a=cap_a,
                            caption_b=cap_b,
                        )
                    )
        return tasks

    def _execute(
        self, store: EvalStore, config: EvalConfig, *, force: bool
    ) -> EvalRunStatus:
        started_at = now_iso()
        try:
            judge = self._resolve_judge(config)
            tasks = self._plan_tasks(store, config, force=force)
        except Exception as exc:
            failed_status = EvalRunStatus(
                status=RUN_STATUS_FAILED,
                started_at=started_at,
                finished_at=now_iso(),
                error=str(exc),
            )
            store.write_run_status(failed_status)
            self._notify(failed_status)
            raise

        total, done, failed = len(tasks), 0, 0
        dim_schema = (
            dimension_response_schema(config.dimensions)
            if config.mode in (MODE_DIMENSION, MODE_BOTH)
            else None
        )
        pair_schema = pairwise_response_schema()
        status = EvalRunStatus(
            status=RUN_STATUS_RUNNING, total=total, started_at=started_at
        )
        store.write_run_status(status)
        self._notify(status)

        for task in tasks:
            if self._stop_event.is_set():
                interrupted = EvalRunStatus(
                    status=RUN_STATUS_INTERRUPTED,
                    total=total,
                    done=done,
                    failed=failed,
                    started_at=started_at,
                    finished_at=now_iso(),
                )
                store.write_run_status(interrupted)
                self._notify(interrupted)
                return interrupted
            try:
                record = (
                    self._run_dim_task(judge, config, task, dim_schema)
                    if isinstance(task, _DimTask)
                    else self._run_pair_task(judge, task, pair_schema)
                )
                store.append_score(record)
                done += 1
            except (LLMError, EvalJudgeFormatError, OSError) as exc:
                logger.warning("评测任务失败（item=%s）：%s", task.item, exc)
                failed += 1
            status = EvalRunStatus(
                status=RUN_STATUS_RUNNING,
                total=total,
                done=done,
                failed=failed,
                started_at=started_at,
            )
            store.write_run_status(status)
            self._notify(status)

        final = EvalRunStatus(
            status=RUN_STATUS_COMPLETED,
            total=total,
            done=done,
            failed=failed,
            started_at=started_at,
            finished_at=now_iso(),
        )
        store.write_run_status(final)
        self._notify(final)
        return final

    def _run_dim_task(
        self,
        judge: _JudgeRuntime,
        config: EvalConfig,
        task: _DimTask,
        schema: dict[str, object] | None,
    ) -> DimensionScoreRecord:
        messages = build_dimension_messages(
            prompt_body=judge.prompt_body,
            skill_texts=judge.skill_texts,
            media=_build_media_part(task.asset_path),
            candidate_caption=task.caption,
        )
        verdict = self._call_with_retry(
            lambda: judge.caller.call(
                messages,
                schema=schema,
                schema_name="dimension_eval",
                parse=lambda raw: parse_dimension_output(raw, config.dimensions),
            )
        )
        return DimensionScoreRecord(
            source="ai",
            item=task.item,
            batch_seq=task.batch_seq,
            scores=verdict.scores,
            reason=verdict.reason,
            updated_at=now_iso(),
        )

    def _run_pair_task(
        self, judge: _JudgeRuntime, task: _PairTask, schema: dict[str, object]
    ) -> PairwiseScoreRecord:
        swapped = bool(self._rng.choice((False, True)))
        messages = build_pairwise_messages(
            prompt_body=judge.prompt_body,
            skill_texts=judge.skill_texts,
            media=_build_media_part(task.asset_path),
            caption_a=task.caption_b if swapped else task.caption_a,
            caption_b=task.caption_a if swapped else task.caption_b,
        )
        verdict = self._call_with_retry(
            lambda: judge.caller.call(
                messages,
                schema=schema,
                schema_name="pairwise_eval",
                parse=parse_pairwise_output,
            )
        )
        winner: WinnerChoice = (
            "tie"
            if verdict.winner == "tie"
            else (
                ("b" if swapped else "a")
                if verdict.winner == "A"
                else ("a" if swapped else "b")
            )
        )
        return PairwiseScoreRecord(
            source="ai",
            item=task.item,
            pair_a=task.pair_a,
            pair_b=task.pair_b,
            winner=winner,
            reason=verdict.reason,
            updated_at=now_iso(),
        )

    def _call_with_retry[T](self, fn: Callable[[], T]) -> T:
        for attempt in range(_MAX_AUTO_ATTEMPTS):
            try:
                return fn()
            except _TRANSIENT_ERRORS:
                if attempt + 1 >= _MAX_AUTO_ATTEMPTS or self._stop_event.is_set():
                    raise
                self._stop_event.wait(_BACKOFF_BASE_SECONDS * (2**attempt))
        raise RuntimeError("不可达分支")  # pragma: no cover

    def _notify(self, status: EvalRunStatus) -> None:
        if self._on_progress is not None:
            self._on_progress(status)
