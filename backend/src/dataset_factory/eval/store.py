"""工作目录直挂的评测存储（.dsf/eval/）：config.json、scores.jsonl、run.json。"""

from __future__ import annotations

import json
import os
import platform
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, cast

from .._clock import now_iso
from .._fs import atomic_write_text
from ..strategies import BatchNotFoundError
from ..strategies.batches import get_batch
from ..workdir.locks import (
    RunLock,
    RunOccupiedError,
    StateLock,
    maintenance_guard,
    require_workdir_writable,
)
from .config import (
    KIND_BINARY,
    KIND_SCORE5,
    EvalConfig,
    default_eval_config,
    validate_config,
)
from .errors import (
    EvalConfigCorruptedError,
    EvalConfigError,
    EvalDataCorruptedError,
    EvalRunOccupiedError,
)

__all__ = [
    "RUN_STATUS_COMPLETED",
    "RUN_STATUS_FAILED",
    "RUN_STATUS_IDLE",
    "RUN_STATUS_INTERRUPTED",
    "RUN_STATUS_RUNNING",
    "DimensionScoreRecord",
    "EvalRunStatus",
    "EvalStore",
    "ItemReviewRecord",
    "PairwiseScoreRecord",
    "ScoreRecord",
    "ScoreSource",
    "ScoreValue",
    "WinnerChoice",
    "clear_eval_results",
    "read_eval_config",
    "read_eval_run_status",
    "record_item_review",
    "record_manual_score",
    "save_eval_config",
]

ScoreSource = Literal["ai", "human"]
WinnerChoice = Literal["a", "b", "tie"]
RunStatusKind = Literal["idle", "running", "completed", "interrupted", "failed"]
ScoreValue = int | bool

RUN_STATUS_IDLE: RunStatusKind = "idle"
RUN_STATUS_RUNNING: RunStatusKind = "running"
RUN_STATUS_COMPLETED: RunStatusKind = "completed"
RUN_STATUS_INTERRUPTED: RunStatusKind = "interrupted"
RUN_STATUS_FAILED: RunStatusKind = "failed"

_VALID_SOURCES: frozenset[str] = frozenset({"ai", "human"})
_VALID_WINNERS: frozenset[str] = frozenset({"a", "b", "tie"})
_VALID_RUN_STATUSES: frozenset[str] = frozenset(
    {
        RUN_STATUS_IDLE,
        RUN_STATUS_RUNNING,
        RUN_STATUS_COMPLETED,
        RUN_STATUS_INTERRUPTED,
        RUN_STATUS_FAILED,
    }
)
_EVAL_OCCUPIED_DETAIL = "该工作目录正有评测运行在进行中（评测与打标可并行、评测之间互斥），请等待结束或先停止后再试。"


@dataclass(frozen=True)
class DimensionScoreRecord:
    """一条维度打分记录（键：(source, item, batch_seq)）。"""

    source: ScoreSource
    item: str
    batch_seq: int
    scores: dict[str, ScoreValue]
    reason: str
    updated_at: str
    kind: Literal["dimension"] = "dimension"

    def key(self) -> tuple[ScoreSource, str, int]:
        """去重覆盖键。"""
        return (self.source, self.item, self.batch_seq)

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {
            "kind": self.kind,
            "source": self.source,
            "item": self.item,
            "batch_seq": self.batch_seq,
            "scores": dict(self.scores),
            "reason": self.reason,
            "updated_at": self.updated_at,
        }


@dataclass(frozen=True)
class PairwiseScoreRecord:
    """一条两两对比记录（规范序 pair_a < pair_b，键：(source, item, pair_a, pair_b)）。"""

    source: ScoreSource
    item: str
    pair_a: int
    pair_b: int
    winner: WinnerChoice
    reason: str
    updated_at: str
    kind: Literal["pairwise"] = "pairwise"

    def key(self) -> tuple[ScoreSource, str, int, int]:
        """去重覆盖键。"""
        return (self.source, self.item, self.pair_a, self.pair_b)

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {
            "kind": self.kind,
            "source": self.source,
            "item": self.item,
            "pair_a": self.pair_a,
            "pair_b": self.pair_b,
            "winner": self.winner,
            "reason": self.reason,
            "updated_at": self.updated_at,
        }


ScoreRecord = DimensionScoreRecord | PairwiseScoreRecord


@dataclass(frozen=True)
class ItemReviewRecord:
    """单条素材的复查状态、采用版本与备注（落盘 .dsf/eval/reviews.json）。"""

    item: str
    reviewed: bool = False
    adopted_seq: int | None = None
    note: str = ""
    updated_at: str = ""

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {
            "reviewed": self.reviewed,
            "adopted_seq": self.adopted_seq,
            "note": self.note,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_json(cls, item: str, data: object) -> ItemReviewRecord:
        """从 JSON 对象反序列化；结构损坏抛 EvalDataCorruptedError。"""
        if not isinstance(data, dict):
            raise EvalDataCorruptedError(f"评测复查记录（{item}）格式损坏。")
        raw = cast("dict[str, object]", data)
        reviewed = raw.get("reviewed", False)
        adopted_seq = raw.get("adopted_seq")
        note = raw.get("note", "")
        updated_at = raw.get("updated_at", "")
        if (
            not isinstance(reviewed, bool)
            or (
                adopted_seq is not None
                and (
                    isinstance(adopted_seq, bool)
                    or not isinstance(adopted_seq, int)
                    or adopted_seq < 1
                )
            )
            or not isinstance(note, str)
            or not isinstance(updated_at, str)
        ):
            raise EvalDataCorruptedError(f"评测复查记录（{item}）字段损坏。")
        return cls(
            item=item,
            reviewed=reviewed,
            adopted_seq=adopted_seq,
            note=note,
            updated_at=updated_at,
        )


@dataclass(frozen=True)
class EvalRunStatus:
    """最近一次 AI 自动评测的运行状态（.dsf/eval/run.json）。"""

    status: RunStatusKind = RUN_STATUS_IDLE
    total: int = 0
    done: int = 0
    failed: int = 0
    started_at: str | None = None
    finished_at: str | None = None
    error: str | None = None

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {
            "status": self.status,
            "total": self.total,
            "done": self.done,
            "failed": self.failed,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "error": self.error,
        }

    @classmethod
    def from_json(cls, data: object) -> EvalRunStatus:
        """从 JSON 对象反序列化；结构不对抛 EvalDataCorruptedError。"""
        if not isinstance(data, dict):
            raise EvalDataCorruptedError("评测运行状态文件（run.json）格式损坏。")
        raw = cast("dict[str, object]", data)
        status = raw.get("status")
        total, done, failed = (
            raw.get("total", 0),
            raw.get("done", 0),
            raw.get("failed", 0),
        )
        started_at, finished_at, error = (
            raw.get("started_at"),
            raw.get("finished_at"),
            raw.get("error"),
        )
        if (
            not isinstance(status, str)
            or status not in _VALID_RUN_STATUSES
            or any(
                isinstance(v, bool) or not isinstance(v, int)
                for v in (total, done, failed)
            )
            or any(
                v is not None and not isinstance(v, str)
                for v in (started_at, finished_at, error)
            )
        ):
            raise EvalDataCorruptedError("评测运行状态文件（run.json）字段损坏。")
        return cls(
            status=cast("RunStatusKind", status),
            total=cast("int", total),
            done=cast("int", done),
            failed=cast("int", failed),
            started_at=cast("str | None", started_at),
            finished_at=cast("str | None", finished_at),
            error=cast("str | None", error),
        )


def _parse_score_line(line: str, lineno: int) -> ScoreRecord:
    """解析 scores.jsonl 单行，非法行抛 EvalDataCorruptedError。"""
    try:
        data: object = json.loads(line)
    except json.JSONDecodeError as exc:
        raise EvalDataCorruptedError(
            f"评测打分记录第 {lineno} 行不是合法 JSON——请检查或清空 .dsf/eval/scores.jsonl。"
        ) from exc
    if not isinstance(data, dict):
        raise EvalDataCorruptedError(f"评测打分记录第 {lineno} 行不是 JSON 对象。")
    raw = cast("dict[str, object]", data)
    kind, source, item = raw.get("kind"), raw.get("source"), raw.get("item")
    reason, updated_at = raw.get("reason", ""), raw.get("updated_at", "")
    if (
        not isinstance(source, str)
        or source not in _VALID_SOURCES
        or not isinstance(item, str)
        or not item.strip()
        or not isinstance(reason, str)
        or not isinstance(updated_at, str)
    ):
        raise EvalDataCorruptedError(f"评测打分记录第 {lineno} 行公共字段损坏。")
    typed_source = cast("ScoreSource", source)

    if kind == "dimension":
        batch_seq, raw_scores = raw.get("batch_seq"), raw.get("scores")
        if (
            isinstance(batch_seq, bool)
            or not isinstance(batch_seq, int)
            or batch_seq < 1
            or not isinstance(raw_scores, dict)
        ):
            raise EvalDataCorruptedError(f"评测维度打分记录第 {lineno} 行字段损坏。")
        scores: dict[str, ScoreValue] = {}
        for dim_name, val in cast("dict[object, object]", raw_scores).items():
            if not isinstance(dim_name, str):
                raise EvalDataCorruptedError(f"评测维度打分记录第 {lineno} 行键非法。")
            if isinstance(val, bool) or (isinstance(val, int) and 1 <= val <= 5):
                scores[dim_name] = val
            else:
                raise EvalDataCorruptedError(
                    f"评测维度打分记录第 {lineno} 行维度「{dim_name}」的值非法。"
                )
        return DimensionScoreRecord(
            source=typed_source,
            item=item,
            batch_seq=batch_seq,
            scores=scores,
            reason=reason,
            updated_at=updated_at,
        )

    if kind == "pairwise":
        pair_a, pair_b, winner = raw.get("pair_a"), raw.get("pair_b"), raw.get("winner")
        if (
            isinstance(pair_a, bool)
            or not isinstance(pair_a, int)
            or pair_a < 1
            or isinstance(pair_b, bool)
            or not isinstance(pair_b, int)
            or pair_b <= pair_a
            or not isinstance(winner, str)
            or winner not in _VALID_WINNERS
        ):
            raise EvalDataCorruptedError(f"评测两两对比记录第 {lineno} 行字段损坏。")
        return PairwiseScoreRecord(
            source=typed_source,
            item=item,
            pair_a=pair_a,
            pair_b=pair_b,
            winner=cast("WinnerChoice", winner),
            reason=reason,
            updated_at=updated_at,
        )

    raise EvalDataCorruptedError(f"评测打分记录第 {lineno} 行 kind 未知：{kind!r}。")


def _current_occupier(operation: str) -> dict[str, object]:
    """构造锁占用者元信息。"""
    return {
        "pid": os.getpid(),
        "host": platform.node(),
        "operation": operation,
        "started_at": now_iso(),
    }


class EvalStore:
    """单个工作目录 ``.dsf/eval/`` 的扁平三文件存储门面。"""

    def __init__(self, workdir_path: Path, *, ensure_dir: bool = True) -> None:
        """定位 `.dsf/eval/`；仅在需要写入时创建目录与锚定目录身份。"""
        self._workdir = workdir_path
        self._dsf_dir = workdir_path / ".dsf"
        self._eval_dir = self._dsf_dir / "eval"
        self._directory_identity: tuple[int, int] | None = None
        if ensure_dir:
            self._ensure_ready()

    def _ensure_ready(self) -> tuple[int, int]:
        if self._directory_identity is not None:
            return self._directory_identity
        with maintenance_guard(self._workdir, timeout=10):
            require_workdir_writable(self._dsf_dir)
            self._eval_dir.mkdir(parents=True, exist_ok=True)
            info = self._dsf_dir.stat()
            self._directory_identity = (info.st_dev, info.st_ino)
        return self._directory_identity

    @property
    def config_file(self) -> Path:
        """`.dsf/eval/config.json` 路径。"""
        return self._eval_dir / "config.json"

    @property
    def scores_file(self) -> Path:
        """`.dsf/eval/scores.jsonl` 路径。"""
        return self._eval_dir / "scores.jsonl"

    @property
    def run_file(self) -> Path:
        """`.dsf/eval/run.json` 路径。"""
        return self._eval_dir / "run.json"

    @property
    def reviews_file(self) -> Path:
        """`.dsf/eval/reviews.json` 路径。"""
        return self._eval_dir / "reviews.json"

    def acquire_run_lock(self, *, operation: str = "eval-run") -> RunLock:
        """非阻塞获取 `.dsf/eval/run.lock`；被占用时抛 EvalRunOccupiedError。"""
        self._ensure_ready()
        lock = RunLock(
            self._eval_dir,
            occupied_detail=_EVAL_OCCUPIED_DETAIL,
            occupier_role="评测运行",
        )
        try:
            lock.acquire(_current_occupier(operation))
        except RunOccupiedError as exc:
            raise EvalRunOccupiedError(str(exc), occupier=exc.occupier) from exc
        return lock

    def is_run_locked(self) -> tuple[bool, dict[str, object] | None]:
        """非阻塞探测 `.dsf/eval/run.lock` 是否正被持有。"""
        if not self._eval_dir.is_dir():
            return False, None
        lock = RunLock(
            self._eval_dir,
            occupied_detail=_EVAL_OCCUPIED_DETAIL,
            occupier_role="评测运行",
        )
        try:
            lock.acquire(_current_occupier("eval-probe"))
        except RunOccupiedError as exc:
            return True, exc.occupier
        else:
            lock.release()
            return False, None

    def read_config(self) -> EvalConfig:
        """读取配置；文件不存在返回空默认配置，损坏抛 EvalConfigCorruptedError。"""
        if not self.config_file.exists():
            return default_eval_config()
        try:
            data: object = json.loads(self.config_file.read_text(encoding="utf-8"))
        except (UnicodeDecodeError, OSError, json.JSONDecodeError) as exc:
            raise EvalConfigCorruptedError(
                f"评测配置文件损坏或无法读取（{self.config_file}）。"
            ) from exc
        return EvalConfig.from_json(data)

    def write_config(self, config: EvalConfig) -> None:
        """原子写入配置（持状态锁）。"""
        lock = StateLock(self._eval_dir, directory_identity=self._ensure_ready())
        lock.acquire()
        try:
            atomic_write_text(
                self.config_file,
                json.dumps(config.to_json(), ensure_ascii=False, indent=2),
            )
        finally:
            lock.release()

    def _read_run_status_raw(self) -> EvalRunStatus:
        if not self.run_file.exists():
            return EvalRunStatus()
        try:
            data: object = json.loads(self.run_file.read_text(encoding="utf-8"))
        except (UnicodeDecodeError, OSError, json.JSONDecodeError) as exc:
            raise EvalDataCorruptedError(
                f"评测运行状态文件损坏或无法读取（{self.run_file}）。"
            ) from exc
        return EvalRunStatus.from_json(data)

    def read_run_status(self) -> EvalRunStatus:
        """读取运行状态；若 running 但无进程持锁则在持锁二次确认后自愈为 interrupted。"""
        status = self._read_run_status_raw()
        if status.status != RUN_STATUS_RUNNING or not self._eval_dir.is_dir():
            return status
        lock = RunLock(
            self._eval_dir,
            occupier_role="评测运行",
        )
        try:
            lock.acquire(_current_occupier("eval-heal"))
        except RunOccupiedError:
            return status
        try:
            # 拿到运行锁后重读 run.json，防止在首次读取与探测锁之间进程刚正常结束
            latest = self._read_run_status_raw()
            if latest.status != RUN_STATUS_RUNNING:
                return latest
            healed = EvalRunStatus(
                status=RUN_STATUS_INTERRUPTED,
                total=latest.total,
                done=latest.done,
                failed=latest.failed,
                started_at=latest.started_at,
                finished_at=latest.finished_at or now_iso(),
                error=latest.error or "上次评测进程异常中断",
            )
            self.write_run_status(healed)
            return healed
        finally:
            lock.release()

    def write_run_status(self, status: EvalRunStatus) -> None:
        """原子写入运行状态（持状态锁）。"""
        lock = StateLock(self._eval_dir, directory_identity=self._ensure_ready())
        lock.acquire()
        try:
            atomic_write_text(
                self.run_file,
                json.dumps(status.to_json(), ensure_ascii=False, indent=2),
            )
        finally:
            lock.release()

    def append_score(self, record: ScoreRecord) -> None:
        """在短时状态锁内向 scores.jsonl 追加一条打分记录。"""
        lock = StateLock(self._eval_dir, directory_identity=self._ensure_ready())
        lock.acquire()
        try:
            with self.scores_file.open("a", encoding="utf-8", newline="\n") as fh:
                fh.write(json.dumps(record.to_json(), ensure_ascii=False) + "\n")
        finally:
            lock.release()

    def read_scores(
        self,
    ) -> tuple[
        dict[tuple[ScoreSource, str, int], DimensionScoreRecord],
        dict[tuple[ScoreSource, str, int, int], PairwiseScoreRecord],
    ]:
        """读取 scores.jsonl，按同键后写覆盖返回最新维度打分与两两对比字典。"""
        dim_map: dict[tuple[ScoreSource, str, int], DimensionScoreRecord] = {}
        pair_map: dict[tuple[ScoreSource, str, int, int], PairwiseScoreRecord] = {}
        if not self.scores_file.exists():
            return dim_map, pair_map
        try:
            content = self.scores_file.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError) as exc:
            raise EvalDataCorruptedError(
                f"评测打分记录文件无法读取（{self.scores_file}）。"
            ) from exc
        for lineno, raw_line in enumerate(content.splitlines(), start=1):
            stripped = raw_line.strip()
            if not stripped:
                continue
            record = _parse_score_line(stripped, lineno)
            if isinstance(record, DimensionScoreRecord):
                dim_map[record.key()] = record
            else:
                pair_map[record.key()] = record
        return dim_map, pair_map

    def read_reviews(self) -> dict[str, ItemReviewRecord]:
        """读取 .dsf/eval/reviews.json；文件不存在返回空字典。"""
        if not self.reviews_file.exists():
            return {}
        try:
            parsed: object = json.loads(self.reviews_file.read_text(encoding="utf-8"))
        except (UnicodeDecodeError, OSError, json.JSONDecodeError) as exc:
            raise EvalDataCorruptedError(
                f"评测复查记录文件损坏或无法读取（{self.reviews_file}）。"
            ) from exc
        if not isinstance(parsed, dict):
            raise EvalDataCorruptedError(
                "评测复查记录文件（reviews.json）顶层应为对象。"
            )
        result: dict[str, ItemReviewRecord] = {}
        for item_key, value in cast("dict[object, object]", parsed).items():
            if not isinstance(item_key, str) or not item_key.strip():
                raise EvalDataCorruptedError("评测复查记录存在非法素材键名。")
            result[item_key] = ItemReviewRecord.from_json(item_key, value)
        return result

    def write_review(self, record: ItemReviewRecord) -> ItemReviewRecord:
        """在短时状态锁内原子更新单条素材的复查记录。"""
        lock = StateLock(self._eval_dir, directory_identity=self._ensure_ready())
        lock.acquire()
        try:
            reviews = self.read_reviews()
            reviews[record.item] = record
            payload = {k: v.to_json() for k, v in sorted(reviews.items())}
            atomic_write_text(
                self.reviews_file,
                json.dumps(payload, ensure_ascii=False, indent=2),
            )
            return record
        finally:
            lock.release()

    def clear_scores(self, source: Literal["ai", "human", "all"] = "all") -> int:
        """清空指定来源的评测记录；运行中禁止清空（抛 EvalRunOccupiedError）。"""
        run_lock = self.acquire_run_lock(operation="eval-clear")
        try:
            lock = StateLock(self._eval_dir, directory_identity=self._ensure_ready())
            lock.acquire()
            try:
                try:
                    dim_map, pair_map = self.read_scores()
                    all_records: list[ScoreRecord] = [
                        *dim_map.values(),
                        *pair_map.values(),
                    ]
                    kept = (
                        []
                        if source == "all"
                        else [r for r in all_records if r.source != source]
                    )
                    removed = len(all_records) - len(kept)
                except EvalDataCorruptedError:
                    if source != "all":
                        raise
                    kept = []
                    removed = (
                        sum(
                            1
                            for line in self.scores_file.read_text(
                                encoding="utf-8", errors="replace"
                            ).splitlines()
                            if line.strip()
                        )
                        if self.scores_file.exists()
                        else 0
                    )
                if kept:
                    atomic_write_text(
                        self.scores_file,
                        "".join(
                            json.dumps(r.to_json(), ensure_ascii=False) + "\n"
                            for r in kept
                        ),
                    )
                elif self.scores_file.exists():
                    self.scores_file.unlink()
                if source in ("ai", "all") and self.run_file.exists():
                    self.run_file.unlink()
                if source in ("human", "all") and self.reviews_file.exists():
                    self.reviews_file.unlink()
                return removed
            finally:
                lock.release()
        finally:
            run_lock.release()


def read_eval_config(workdir: Path) -> EvalConfig:
    """读取工作目录评测配置（未配置返回空默认配置）。"""
    return EvalStore(workdir, ensure_dir=False).read_config()


def save_eval_config(workdir: Path, config: EvalConfig) -> EvalConfig:
    """校验并保存工作目录评测配置；运行中禁止修改（抛 EvalRunOccupiedError）。"""
    validate_config(config, workdir, require_judge=False)
    store = EvalStore(workdir, ensure_dir=True)
    run_lock = store.acquire_run_lock(operation="eval-config")
    try:
        store.write_config(config)
    finally:
        run_lock.release()
    return config


def read_eval_run_status(workdir: Path) -> EvalRunStatus:
    """读取工作目录最近一次 AI 评测运行状态。"""
    return EvalStore(workdir, ensure_dir=False).read_run_status()


def clear_eval_results(
    workdir: Path, source: Literal["ai", "human", "all"] = "all"
) -> int:
    """清空工作目录评测结果，返回清理的记录条数。"""
    if source not in ("ai", "human", "all"):
        raise EvalConfigError("source 参数须为 ai、human 或 all。")
    return EvalStore(workdir, ensure_dir=True).clear_scores(source)


def record_manual_score(
    workdir: Path,
    *,
    kind: Literal["dimension", "pairwise"],
    item: str,
    batch_seq: int | None = None,
    scores: dict[str, ScoreValue] | None = None,
    pair_a: int | None = None,
    pair_b: int | None = None,
    winner: WinnerChoice | None = None,
    reason: str = "",
) -> ScoreRecord:
    """校验并写入一条人工打分记录（维度打分或两两对比），支持 AI 运行期间并发安全写入。"""
    clean_item = item.strip()
    if not clean_item:
        raise EvalConfigError("素材条目名（item）不能为空。")
    store = EvalStore(workdir, ensure_dir=True)
    config = store.read_config()
    now = now_iso()

    if kind == "dimension":
        if batch_seq is None or batch_seq not in config.candidates:
            raise EvalConfigError(
                f"批次 s{batch_seq} 不在当前评测配置的候选批次中——请先配置候选批次。"
            )
        if not scores:
            raise EvalConfigError("维度打分必须提供至少一个维度的分值。")
        dim_by_name = {dim.name: dim for dim in config.dimensions}
        validated: dict[str, ScoreValue] = {}
        problems: list[str] = []
        for dim_name, val in scores.items():
            spec = dim_by_name.get(dim_name)
            if spec is None:
                problems.append(f"维度「{dim_name}」不在当前评测配置中")
            elif spec.kind == KIND_BINARY:
                if isinstance(val, bool):
                    validated[dim_name] = val
                else:
                    problems.append(f"是非维度「{dim_name}」的值须为布尔值")
            elif spec.kind == KIND_SCORE5:
                if isinstance(val, bool) or not (1 <= val <= 5):
                    problems.append(f"评分维度「{dim_name}」的值须为 1–5 的整数")
                else:
                    validated[dim_name] = val
        if problems:
            raise EvalConfigError("；".join(problems))
        record: ScoreRecord = DimensionScoreRecord(
            source="human",
            item=clean_item,
            batch_seq=batch_seq,
            scores=validated,
            reason=reason.strip(),
            updated_at=now,
        )
        store.append_score(record)
        return record

    if pair_a is None or pair_b is None or pair_a == pair_b:
        raise EvalConfigError(
            "两两对比必须指定两个不同的候选批次（pair_a 与 pair_b）。"
        )
    if pair_a not in config.candidates or pair_b not in config.candidates:
        raise EvalConfigError("两两对比的批次均须在当前评测配置的候选批次中。")
    if winner not in _VALID_WINNERS:
        raise EvalConfigError("胜方（winner）须为 a、b 或 tie。")
    norm_a, norm_b, norm_winner = pair_a, pair_b, winner
    if norm_a > norm_b:
        norm_a, norm_b = norm_b, norm_a
        norm_winner = (
            "b" if norm_winner == "a" else ("a" if norm_winner == "b" else "tie")
        )
    pair_record = PairwiseScoreRecord(
        source="human",
        item=clean_item,
        pair_a=norm_a,
        pair_b=norm_b,
        winner=norm_winner,
        reason=reason.strip(),
        updated_at=now,
    )
    store.append_score(pair_record)
    return pair_record


def record_item_review(
    workdir: Path,
    *,
    item: str,
    reviewed: bool | None = None,
    adopted_seq: int | None = None,
    clear_adopted: bool = False,
    note: str | None = None,
) -> ItemReviewRecord:
    """更新单条素材的复查状态、采用版本或备注（支持增量局部更新，与 AI 评测并行安全）。"""
    clean_item = item.strip()
    if not clean_item:
        raise EvalConfigError("素材条目名（item）不能为空。")
    if adopted_seq is not None:
        if isinstance(adopted_seq, bool) or adopted_seq < 1:
            raise EvalConfigError("采用批次序号须为正整数。")
        try:
            get_batch(workdir, adopted_seq)
        except BatchNotFoundError as exc:
            raise EvalConfigError(
                f"采用批次 s{adopted_seq} 在当前工作目录中不存在。"
            ) from exc
    store = EvalStore(workdir, ensure_dir=True)
    existing = store.read_reviews().get(clean_item)
    next_reviewed = (
        reviewed
        if reviewed is not None
        else (existing.reviewed if existing is not None else False)
    )
    if clear_adopted:
        next_adopted: int | None = None
    elif adopted_seq is not None:
        next_adopted = adopted_seq
    else:
        next_adopted = existing.adopted_seq if existing is not None else None
    next_note = (
        note.strip()
        if note is not None
        else (existing.note if existing is not None else "")
    )
    record = ItemReviewRecord(
        item=clean_item,
        reviewed=next_reviewed,
        adopted_seq=next_adopted,
        note=next_note,
        updated_at=now_iso(),
    )
    return store.write_review(record)
