"""eval 域的异常类型：统一类型化异常，消息可操作、fail loud。

异常 → HTTP problem+json type slug 的映射落于 api/app.py：
- EvalConfigError → 400 eval-config-invalid
- EvalConfigCorruptedError → 409 eval-config-corrupted
- EvalDataCorruptedError → 409 eval-data-corrupted
- EvalRunOccupiedError → 409 eval-run-occupied
- EvalRunNotActiveError → 404 eval-run-not-active
"""

from __future__ import annotations

from typing import Any


class EvalError(Exception):
    """评测域错误的基类；消息只描述「哪里错、怎么修」。"""


class EvalConfigError(EvalError):
    """评测配置或人工打分输入不合法——HTTP 400（eval-config-invalid）。"""


class EvalConfigCorruptedError(EvalError):
    """评测配置文件损坏（读不了或形状不对）——HTTP 409（eval-config-corrupted）。"""


class EvalDataCorruptedError(EvalError):
    """评测数据文件（scores.jsonl / run.json）损坏——HTTP 409（eval-data-corrupted）。"""


class EvalRunOccupiedError(EvalError):
    """该工作目录已有评测运行在跑——HTTP 409（eval-run-occupied）。"""

    def __init__(self, message: str, *, occupier: dict[str, Any] | None) -> None:
        """携占用者信息（进程号 / 启动时间），供 API 层挂到 problem 扩展字段。"""
        super().__init__(message)
        self.occupier = occupier


class EvalRunNotActiveError(EvalError):
    """当前工作目录没有进行中的评测运行——HTTP 404（eval-run-not-active）。"""


class EvalJudgeFormatError(EvalError):
    """裁判模型输出解析或校验不过——触发修复重试或转条目级失败。"""

    def __init__(self, problems: list[str]) -> None:
        """携问题清单（每句一个可读问题）。"""
        super().__init__("；".join(problems))
        self.problems = problems
