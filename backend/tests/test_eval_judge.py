"""eval/judge.py 单元测试：消息组装、Schema 派生、解析、三级降级与修复重试。"""

from __future__ import annotations

from collections.abc import Iterator, Sequence

import pytest

from dataset_factory.eval import (
    KIND_BINARY,
    KIND_SCORE5,
    DimensionSpec,
    EvalJudgeFormatError,
    JudgeCaller,
    build_dimension_messages,
    build_pairwise_messages,
    dimension_response_schema,
    pairwise_response_schema,
    parse_dimension_output,
    parse_pairwise_output,
)
from dataset_factory.llm import ImagePart, LLMBadRequestError, Message, StreamDelta


class _StructuredFake:
    """支持按 response_format type 模拟拒绝或返回脚本回复的假模型客户端。"""

    def __init__(
        self,
        replies: list[str],
        *,
        reject_modes: set[str] | None = None,
    ) -> None:
        self._replies = list(replies)
        self._reject = reject_modes or set()
        self.modes_called: list[str] = []

    def complete(self, messages: Sequence[Message]) -> str:
        self.modes_called.append("plain")
        if "plain" in self._reject:
            raise LLMBadRequestError("plain rejected")
        return self._replies.pop(0)

    def stream(self, messages: Sequence[Message]) -> Iterator[StreamDelta]:
        yield StreamDelta(kind="content", text=self.complete(messages))

    def complete_structured(
        self,
        messages: Sequence[Message],
        response_format: dict[str, object],
    ) -> str:
        mode = str(response_format.get("type", "plain"))
        self.modes_called.append(mode)
        if mode in self._reject:
            raise LLMBadRequestError(f"{mode} rejected")
        return self._replies.pop(0)


def test_messages_and_schemas() -> None:
    """消息组装包含 skill/media/candidate，Schema 对 score5 用枚举、binary 用 boolean。"""
    dims = [
        DimensionSpec(name="准确性", kind=KIND_SCORE5),
        DimensionSpec(name="无幻觉", kind=KIND_BINARY),
    ]
    dim_schema = dimension_response_schema(dims)
    props = dim_schema["properties"]
    assert isinstance(props, dict)
    assert props["准确性"] == {"type": "integer", "enum": [1, 2, 3, 4, 5]}
    assert props["无幻觉"] == {"type": "boolean"}
    assert "理由" in props

    pair_schema = pairwise_response_schema()
    assert pair_schema["required"] == ["winner", "理由"]

    media = ImagePart(b"\x89PNG")
    dim_msgs = build_dimension_messages(
        prompt_body="sys",
        skill_texts=["rule1"],
        media=media,
        candidate_caption="a cat",
    )
    assert len(dim_msgs) == 2
    assert dim_msgs[0].role == "system"

    pair_msgs = build_pairwise_messages(
        prompt_body="sys",
        skill_texts=[],
        media=media,
        caption_a="cap a",
        caption_b="cap b",
    )
    assert len(pair_msgs) == 2


def test_parse_dimension_and_pairwise_outputs() -> None:
    """解析容忍围栏代码，错误聚合抛出 EvalJudgeFormatError。"""
    dims = [
        DimensionSpec(name="准确性", kind=KIND_SCORE5),
        DimensionSpec(name="无幻觉", kind=KIND_BINARY),
    ]
    verdict = parse_dimension_output(
        '```json\n{"准确性": 5, "无幻觉": true, "理由": "完全准确"}\n```',
        dims,
    )
    assert verdict.scores == {"准确性": 5, "无幻觉": True}
    assert verdict.reason == "完全准确"

    with pytest.raises(EvalJudgeFormatError) as exc_info:
        parse_dimension_output('{"准确性": true, "无幻觉": "有", "理由": ""}', dims)
    assert len(exc_info.value.problems) == 3

    with pytest.raises(EvalJudgeFormatError):
        parse_dimension_output("not json at all", dims)

    pw = parse_pairwise_output('说明：{"winner": "B", "理由": "B更完整"}')
    assert pw.winner == "B"
    assert pw.reason == "B更完整"

    with pytest.raises(EvalJudgeFormatError):
        parse_pairwise_output('{"winner": "C", "理由": ""}')


def test_judge_caller_downgrade_and_repair() -> None:
    """三级降级（json_schema → json_object → plain）+ 修复重试。"""
    fake = _StructuredFake(
        replies=['{"winner": "X", "理由": "错"}', '{"winner": "A", "理由": "修正"}'],
        reject_modes={"json_schema", "json_object"},
    )
    caller = JudgeCaller(fake, repair_limit=2)
    msgs = build_pairwise_messages(
        prompt_body="sys",
        skill_texts=[],
        media=ImagePart(b"img"),
        caption_a="a",
        caption_b="b",
    )
    verdict = caller.call(
        msgs,
        schema=pairwise_response_schema(),
        schema_name="pw",
        parse=parse_pairwise_output,
    )
    assert verdict.winner == "A"
    assert fake.modes_called == ["json_schema", "json_object", "plain", "plain"]


def test_judge_caller_repair_exhausted_and_all_rejected() -> None:
    """修复超限抛 EvalJudgeFormatError；全档被拒抛 LLMBadRequestError。"""
    bad_fake = _StructuredFake(replies=["bad1", "bad2"])
    caller = JudgeCaller(bad_fake, repair_limit=1)
    msgs = build_pairwise_messages(
        prompt_body="sys",
        skill_texts=[],
        media=ImagePart(b"img"),
        caption_a="a",
        caption_b="b",
    )
    with pytest.raises(EvalJudgeFormatError):
        caller.call(
            msgs,
            schema=pairwise_response_schema(),
            schema_name="pw",
            parse=parse_pairwise_output,
        )

    rej_fake = _StructuredFake(
        replies=[], reject_modes={"json_schema", "json_object", "plain"}
    )
    with pytest.raises(LLMBadRequestError):
        JudgeCaller(rej_fake).call(
            msgs,
            schema=pairwise_response_schema(),
            schema_name="pw",
            parse=parse_pairwise_output,
        )
