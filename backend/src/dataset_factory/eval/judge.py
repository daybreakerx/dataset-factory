"""单裁判调用协议：维度打分与单序随机左右盲评的消息组装、Schema 派生、三级降级与修复重试。"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, cast

from ..llm import (
    Completer,
    ImagePart,
    LLMBadRequestError,
    Message,
    StructuredCompleter,
    TextPart,
    VideoPart,
)
from .config import KIND_SCORE5, RESERVED_DIMENSION_NAME, DimensionSpec
from .errors import EvalJudgeFormatError

__all__ = [
    "DimensionVerdict",
    "JudgeCaller",
    "PairwiseVerdict",
    "build_dimension_messages",
    "build_pairwise_messages",
    "dimension_response_schema",
    "pairwise_response_schema",
    "parse_dimension_output",
    "parse_pairwise_output",
]

_SKILL_OPEN = "<skill>"
_SKILL_CLOSE = "</skill>"
_MODE_SCHEMA = "json_schema"
_MODE_JSON = "json_object"
_MODE_PLAIN = "plain"

_PAIRWISE_RULE = (
    "比较规则：准确性优先——任一条有编造（幻觉）直接判负；都不编造时，"
    "比谁对画面的描述更准确、更完整；两条皆编造或难分高下判 tie。"
    '只输出 JSON 对象：{"winner": "A" 或 "B" 或 "tie", "理由": "判定理由"}。'
)


@dataclass(frozen=True)
class DimensionVerdict:
    """一次维度打分的解析结果：各维度取值（1-5 整数或布尔值）+ 理由。"""

    scores: dict[str, int | bool]
    reason: str


@dataclass(frozen=True)
class PairwiseVerdict:
    """一次两两对比的解析结果：胜方（A / B / tie）+ 理由。"""

    winner: Literal["A", "B", "tie"]
    reason: str


def _skill_parts(skill_texts: list[str]) -> list[TextPart]:
    """裁判技能包逐个用 <skill> 包裹。"""
    return [TextPart(f"{_SKILL_OPEN}\n{text}\n{_SKILL_CLOSE}") for text in skill_texts]


def build_dimension_messages(
    *,
    prompt_body: str,
    skill_texts: list[str],
    media: ImagePart | VideoPart,
    candidate_caption: str,
) -> list[Message]:
    """组装一次维度打分调用：身份盲化，仅包含素材与候选 caption。"""
    parts: list[TextPart | ImagePart | VideoPart] = [
        *_skill_parts(skill_texts),
        media,
        TextPart(f"<candidate>\n{candidate_caption}\n</candidate>"),
    ]
    return [
        Message(role="system", parts=(TextPart(prompt_body),)),
        Message(role="user", parts=tuple(parts)),
    ]


def build_pairwise_messages(
    *,
    prompt_body: str,
    skill_texts: list[str],
    media: ImagePart | VideoPart,
    caption_a: str,
    caption_b: str,
) -> list[Message]:
    """组装一次单序随机左右盲评调用。"""
    parts: list[TextPart | ImagePart | VideoPart] = [
        *_skill_parts(skill_texts),
        media,
        TextPart(f"<caption-a>\n{caption_a}\n</caption-a>"),
        TextPart(f"<caption-b>\n{caption_b}\n</caption-b>"),
        TextPart(_PAIRWISE_RULE),
    ]
    return [
        Message(role="system", parts=(TextPart(prompt_body),)),
        Message(role="user", parts=tuple(parts)),
    ]


def dimension_response_schema(dimensions: list[DimensionSpec]) -> dict[str, object]:
    """由维度清单派生维度打分输出的 JSON Schema（score5: 1..5, binary: boolean）。"""
    properties: dict[str, object] = {}
    required: list[str] = []
    for dim in dimensions:
        if dim.kind == KIND_SCORE5:
            properties[dim.name] = {"type": "integer", "enum": [1, 2, 3, 4, 5]}
        else:
            properties[dim.name] = {"type": "boolean"}
        required.append(dim.name)
    properties[RESERVED_DIMENSION_NAME] = {"type": "string"}
    required.append(RESERVED_DIMENSION_NAME)
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": properties,
        "required": required,
    }


def pairwise_response_schema() -> dict[str, object]:
    """两两对比输出的 JSON Schema。"""
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "winner": {"type": "string", "enum": ["A", "B", "tie"]},
            RESERVED_DIMENSION_NAME: {"type": "string"},
        },
        "required": ["winner", RESERVED_DIMENSION_NAME],
    }


def parse_dimension_output(
    raw: str, dimensions: list[DimensionSpec]
) -> DimensionVerdict:
    """解析维度打分输出；任何问题聚合抛 EvalJudgeFormatError。"""
    data = _extract_json_object(raw)
    if data is None:
        raise EvalJudgeFormatError(["输出里找不到 JSON 对象"])
    problems: list[str] = []
    scores: dict[str, int | bool] = {}
    for dim in dimensions:
        value = data.get(dim.name)
        if dim.kind == KIND_SCORE5:
            if (
                isinstance(value, bool)
                or not isinstance(value, int)
                or not (1 <= value <= 5)
            ):
                problems.append(
                    f"维度「{dim.name}」的分数须为 1–5 的整数，实际为 {value!r}"
                )
            else:
                scores[dim.name] = value
        elif isinstance(value, bool):
            scores[dim.name] = value
        else:
            problems.append(
                f"是非维度「{dim.name}」的判定须为布尔值 true/false，实际为 {value!r}"
            )
    reason_raw = data.get(RESERVED_DIMENSION_NAME)
    reason = reason_raw if isinstance(reason_raw, str) else ""
    if not reason.strip():
        problems.append(f"「{RESERVED_DIMENSION_NAME}」须为非空文本")
    if problems:
        raise EvalJudgeFormatError(problems)
    return DimensionVerdict(scores=scores, reason=reason.strip())


def parse_pairwise_output(raw: str) -> PairwiseVerdict:
    """解析两两对比输出；问题聚合抛 EvalJudgeFormatError。"""
    data = _extract_json_object(raw)
    if data is None:
        raise EvalJudgeFormatError(["输出里找不到 JSON 对象"])
    problems: list[str] = []
    winner = data.get("winner")
    if winner not in ("A", "B", "tie"):
        problems.append(f"winner 须为 A、B 或 tie，实际为 {winner!r}")
    reason_raw = data.get(RESERVED_DIMENSION_NAME)
    reason = reason_raw if isinstance(reason_raw, str) else ""
    if not reason.strip():
        problems.append(f"「{RESERVED_DIMENSION_NAME}」须为非空文本")
    if problems:
        raise EvalJudgeFormatError(problems)
    return PairwiseVerdict(
        winner=cast("Literal['A', 'B', 'tie']", winner),
        reason=reason.strip(),
    )


def _extract_json_object(raw: str) -> dict[str, object] | None:
    """从模型输出提取 JSON 对象（容忍代码围栏与前后文本）。"""
    text = raw.strip()
    if text.startswith("```"):
        first_newline = text.find("\n")
        if first_newline != -1:
            text = text[first_newline + 1 :]
        stripped = text.rstrip()
        if stripped.endswith("```"):
            text = stripped[:-3]
    data: object | None = None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            try:
                data = json.loads(text[start : end + 1])
            except json.JSONDecodeError:
                data = None
    if isinstance(data, dict):
        return cast("dict[str, object]", data)
    return None


def _response_payload(
    mode: str, schema: dict[str, object] | None, schema_name: str
) -> dict[str, object] | None:
    """输出档 → response_format 载荷。"""
    if mode == _MODE_PLAIN:
        return None
    if mode == _MODE_JSON:
        return {"type": "json_object"}
    return {
        "type": "json_schema",
        "json_schema": {"name": schema_name, "strict": True, "schema": schema},
    }


def _repair_message(raw: str, problems: list[str]) -> Message:
    """构造修复重试的回喂消息。"""
    text = (
        "你上一条输出未通过校验，问题如下：\n- "
        + "\n- ".join(problems)
        + "\n\n你的上一条输出：\n"
        + raw
        + "\n\n请只输出修正后的 JSON 对象，不要输出任何其他内容。"
    )
    return Message(role="user", parts=(TextPart(text),))


class JudgeCaller:
    """持一个 Completer 执行裁判调用：三级降级（json_schema → json_object → plain）+ 修复重试。"""

    def __init__(self, completer: Completer, *, repair_limit: int = 2) -> None:
        """初始化裁判调用器。"""
        self._completer = completer
        self._repair_limit = repair_limit
        self._structured: StructuredCompleter | None = (
            completer if isinstance(completer, StructuredCompleter) else None
        )

    def call[T](
        self,
        messages: list[Message],
        *,
        schema: dict[str, object] | None,
        schema_name: str,
        parse: Callable[[str], T],
    ) -> T:
        """按档发送、解析与修复重试；全档被拒重抛最后一次 LLMBadRequestError。"""
        tiers = (
            (_MODE_SCHEMA, _MODE_JSON, _MODE_PLAIN)
            if schema is not None and self._structured is not None
            else (_MODE_PLAIN,)
        )
        last_reject: LLMBadRequestError | None = None
        for mode in tiers:
            repair_messages = list(messages)
            attempts = 0
            while True:
                response_format = _response_payload(mode, schema, schema_name)
                try:
                    raw = self._send(repair_messages, response_format)
                except LLMBadRequestError as exc:
                    last_reject = exc
                    break
                try:
                    return parse(raw)
                except EvalJudgeFormatError as format_error:
                    if attempts >= self._repair_limit:
                        raise format_error from None
                    attempts += 1
                    repair_messages = [
                        *repair_messages,
                        Message(role="assistant", parts=(TextPart(raw),)),
                        _repair_message(raw, format_error.problems),
                    ]
        if last_reject is not None:
            raise last_reject
        raise LLMBadRequestError("judge 调用没有可用的输出档。")

    def _send(
        self, messages: list[Message], response_format: dict[str, object] | None
    ) -> str:
        """按档发送请求。"""
        structured = self._structured
        if response_format is None or structured is None:
            return self._completer.complete(messages)
        return structured.complete_structured(messages, response_format)
