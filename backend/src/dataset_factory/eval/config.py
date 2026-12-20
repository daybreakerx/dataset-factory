"""工作目录直挂的极简评测配置模型与校验（.dsf/eval/config.json）。"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, cast

from ..strategies import BatchNotFoundError, StrategyNotFoundError, missing_refs
from ..strategies.batches import get_batch
from ..strategies.store import get_strategy
from .errors import EvalConfigCorruptedError, EvalConfigError

__all__ = [
    "DEFAULT_LOW_SCORE_THRESHOLD",
    "KIND_BINARY",
    "KIND_SCORE5",
    "MODE_BOTH",
    "MODE_DIMENSION",
    "MODE_PAIRWISE",
    "RESERVED_DIMENSION_NAME",
    "DimensionKind",
    "DimensionSpec",
    "EvalConfig",
    "EvalMode",
    "default_eval_config",
    "validate_config",
]

DimensionKind = Literal["score5", "binary"]
EvalMode = Literal["dimension", "pairwise", "both"]

KIND_SCORE5: DimensionKind = "score5"
KIND_BINARY: DimensionKind = "binary"
MODE_DIMENSION: EvalMode = "dimension"
MODE_PAIRWISE: EvalMode = "pairwise"
MODE_BOTH: EvalMode = "both"
RESERVED_DIMENSION_NAME = "理由"
DEFAULT_LOW_SCORE_THRESHOLD = 3.5

_VALID_KINDS: frozenset[str] = frozenset({KIND_SCORE5, KIND_BINARY})
_VALID_MODES: frozenset[str] = frozenset({MODE_DIMENSION, MODE_PAIRWISE, MODE_BOTH})


@dataclass(frozen=True)
class DimensionSpec:
    """单条评测维度定义：名称与类型（1-5 评分或是非判定）。"""

    name: str
    kind: DimensionKind = KIND_SCORE5

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {"name": self.name, "kind": self.kind}


@dataclass(frozen=True)
class EvalConfig:
    """单个工作目录的评测配置（落盘 .dsf/eval/config.json）。"""

    candidates: list[int] = field(default_factory=lambda: list[int]())
    judge_strategy_id: str | None = None
    mode: EvalMode = MODE_DIMENSION
    dimensions: list[DimensionSpec] = field(
        default_factory=lambda: list[DimensionSpec]()
    )
    low_score_threshold: float = DEFAULT_LOW_SCORE_THRESHOLD

    def to_json(self) -> dict[str, object]:
        """序列化为 JSON 字典。"""
        return {
            "candidates": list(self.candidates),
            "judge_strategy_id": self.judge_strategy_id,
            "mode": self.mode,
            "dimensions": [dim.to_json() for dim in self.dimensions],
            "low_score_threshold": self.low_score_threshold,
        }

    @classmethod
    def from_json(cls, data: object) -> EvalConfig:
        """从 JSON 对象反序列化；结构或类型不对抛 EvalConfigCorruptedError。"""
        if not isinstance(data, dict):
            raise EvalConfigCorruptedError(
                "评测配置文件的根不是 JSON 对象——请检查或重置 .dsf/eval/config.json。"
            )
        raw = cast("dict[str, object]", data)

        raw_candidates = raw.get("candidates", [])
        if not isinstance(raw_candidates, list):
            raise EvalConfigCorruptedError("评测配置的 candidates 须为整数列表。")
        candidates: list[int] = []
        for item in cast("list[object]", raw_candidates):
            if isinstance(item, bool) or not isinstance(item, int):
                raise EvalConfigCorruptedError("评测配置的候选批次序号须为正整数。")
            candidates.append(item)

        raw_judge = raw.get("judge_strategy_id")
        if raw_judge is not None and not isinstance(raw_judge, str):
            raise EvalConfigCorruptedError(
                "评测配置的 judge_strategy_id 须为字符串或 null。"
            )
        judge_id = raw_judge.strip() if isinstance(raw_judge, str) else None
        if judge_id == "":
            judge_id = None

        raw_mode = raw.get("mode", MODE_DIMENSION)
        if not isinstance(raw_mode, str) or raw_mode not in _VALID_MODES:
            raise EvalConfigCorruptedError(
                "评测配置的 mode 须为 dimension、pairwise 或 both。"
            )
        mode = cast("EvalMode", raw_mode)

        raw_dims = raw.get("dimensions", [])
        if not isinstance(raw_dims, list):
            raise EvalConfigCorruptedError("评测配置的 dimensions 须为列表。")
        dimensions: list[DimensionSpec] = []
        for entry in cast("list[object]", raw_dims):
            if not isinstance(entry, dict):
                raise EvalConfigCorruptedError("评测维度项须为 JSON 对象。")
            rec = cast("dict[str, object]", entry)
            name = rec.get("name")
            kind = rec.get("kind")
            if not isinstance(name, str) or not isinstance(kind, str):
                raise EvalConfigCorruptedError(
                    "评测维度须包含字符串字段 name 与 kind。"
                )
            if kind not in _VALID_KINDS:
                raise EvalConfigCorruptedError(
                    f"评测维度「{name}」的 kind 须为 score5 或 binary。"
                )
            dimensions.append(
                DimensionSpec(name=name, kind=cast("DimensionKind", kind))
            )

        raw_threshold = raw.get("low_score_threshold", DEFAULT_LOW_SCORE_THRESHOLD)
        if (
            isinstance(raw_threshold, bool)
            or not isinstance(raw_threshold, (int, float))
            or not (1.0 <= float(raw_threshold) <= 5.0)
        ):
            raise EvalConfigCorruptedError(
                "评测配置的 low_score_threshold 须为 1.0–5.0 之间的数字。"
            )

        return cls(
            candidates=candidates,
            judge_strategy_id=judge_id,
            mode=mode,
            dimensions=dimensions,
            low_score_threshold=float(raw_threshold),
        )


def default_eval_config() -> EvalConfig:
    """工作目录尚未配置评测时的空默认配置。"""
    return EvalConfig()


def validate_config(
    config: EvalConfig,
    workdir: Path,
    *,
    require_judge: bool = False,
) -> None:
    """校验评测配置规则与引用存在性，聚合所有问题一次抛出 EvalConfigError。"""
    problems: list[str] = []

    if config.mode not in _VALID_MODES:
        problems.append("评测模式须为 dimension、pairwise 或 both")

    if isinstance(config.low_score_threshold, bool) or not (
        1.0 <= config.low_score_threshold <= 5.0
    ):
        problems.append("低分线阈值（low_score_threshold）须在 1.0–5.0 之间")

    seen_candidates: set[int] = set()
    for seq in config.candidates:
        if isinstance(seq, bool) or seq < 1:
            problems.append(f"候选批次序号须为正整数，实际为 {seq!r}")
            continue
        if seq in seen_candidates:
            problems.append(f"候选批次 s{seq} 重复")
            continue
        seen_candidates.add(seq)
        try:
            get_batch(workdir, seq)
        except BatchNotFoundError:
            problems.append(f"候选批次 s{seq} 在当前工作目录中不存在")

    if config.mode in (MODE_PAIRWISE, MODE_BOTH) and len(seen_candidates) < 2:
        problems.append("包含两两对比模式时至少需要 2 个候选批次")

    if config.mode in (MODE_DIMENSION, MODE_BOTH) and not config.dimensions:
        problems.append("包含维度打分模式时至少需要 1 个评测维度")

    seen_dims: set[str] = set()
    for dim in config.dimensions:
        name = dim.name.strip()
        if not name:
            problems.append("评测维度名称不能为空")
            continue
        if name == RESERVED_DIMENSION_NAME:
            problems.append(f"评测维度名称不可使用保留字「{RESERVED_DIMENSION_NAME}」")
        if name in seen_dims:
            problems.append(f"评测维度「{name}」重复")
        seen_dims.add(name)
        if dim.kind not in _VALID_KINDS:
            problems.append(f"评测维度「{name}」的类型须为 score5 或 binary")

    judge_id = config.judge_strategy_id.strip() if config.judge_strategy_id else None
    if require_judge and not judge_id:
        problems.append("启动 AI 自动评测前必须指定裁判策略（judge_strategy_id）")
    if require_judge and not seen_candidates:
        problems.append("启动 AI 自动评测前至少需要选择 1 个候选批次")

    if judge_id:
        try:
            strategy = get_strategy(judge_id)
        except StrategyNotFoundError:
            problems.append(f"裁判策略 {judge_id} 在策略库中不存在")
        else:
            missing = missing_refs(strategy)
            if missing:
                problems.append(
                    f"裁判策略「{strategy.name}」引用不完整（{'、'.join(missing)}）"
                )

    if problems:
        raise EvalConfigError("；".join(problems))
