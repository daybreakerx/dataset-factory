"""eval/runner.py 单元测试：自动评测执行、增量续跑/强跑、协作停止与失败容错。"""

from __future__ import annotations

import threading
from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest

from dataset_factory.eval import (
    KIND_BINARY,
    KIND_SCORE5,
    MODE_BOTH,
    MODE_DIMENSION,
    RUN_STATUS_COMPLETED,
    RUN_STATUS_INTERRUPTED,
    DimensionSpec,
    EvalConfig,
    EvalRunner,
    EvalRunOccupiedError,
    EvalStore,
    save_eval_config,
    summarize_eval,
)
from dataset_factory.llm import (
    EndpointConfig,
    LLMBadRequestError,
    LLMTimeoutError,
    Message,
    SecretValue,
    StreamDelta,
    create_config,
)
from dataset_factory.prompts import Prompt, save_prompt
from dataset_factory.strategies import create_batch, create_strategy
from dataset_factory.workdir import WorkdirRegistry, product_filename

_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


class _ScriptedCompleter:
    """按脚本返回响应或抛异常，用于测试运行器。"""

    def __init__(self, actions: list[str | Exception]) -> None:
        self._actions = list(actions)
        self.call_count = 0

    def complete(self, messages: Sequence[Message]) -> str:
        self.call_count += 1
        action = self._actions.pop(0)
        if isinstance(action, Exception):
            raise action
        return action

    def stream(self, messages: Sequence[Message]) -> Iterator[StreamDelta]:
        yield StreamDelta(kind="content", text=self.complete(messages))


def _prepare_workdir(tmp_path: Path) -> tuple[Path, str]:
    ep_id = create_config(
        "裁判", "http://127.0.0.1:9999/v1", "mock-judge", SecretValue("test-key")
    )
    prompt_id = save_prompt(
        Prompt(name="裁判提示词", description="", body="请严格评测")
    )
    strategy = create_strategy(
        name="裁判策略", endpoint_id=ep_id, prompt_id=prompt_id, skill_ids=[]
    )
    root = tmp_path / "wd"
    root.mkdir()
    (root / "a.png").write_bytes(_TINY_PNG)
    (root / "b.png").write_bytes(_TINY_PNG)
    WorkdirRegistry().register(root, title="评测测试目录")
    create_batch(
        root,
        name="候选1",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    create_batch(
        root,
        name="候选2",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    (root / product_filename(1, "a")).write_text("a-s1", encoding="utf-8")
    (root / product_filename(2, "a")).write_text("a-s2", encoding="utf-8")
    (root / product_filename(1, "b")).write_text("b-s1", encoding="utf-8")
    return root, strategy.id


def test_runner_both_mode_and_incremental_skip(
    tmp_path: Path, temp_data_root: Path
) -> None:
    """both 模式执行维度(3) + 两两(1)=4 个任务；再次运行默认跳过已有，force=True 重跑。"""
    root, judge_id = _prepare_workdir(tmp_path)
    save_eval_config(
        root,
        EvalConfig(
            candidates=[1, 2],
            judge_strategy_id=judge_id,
            mode=MODE_BOTH,
            dimensions=[
                DimensionSpec(name="准确性", kind=KIND_SCORE5),
                DimensionSpec(name="无幻觉", kind=KIND_BINARY),
            ],
        ),
    )

    completer = _ScriptedCompleter(
        [
            '{"准确性": 5, "无幻觉": true, "理由": "好"}',
            '{"准确性": 3, "无幻觉": true, "理由": "中"}',
            '{"winner": "A", "理由": "左更好"}',
            '{"准确性": 4, "无幻觉": false, "理由": "有幻觉"}',
        ]
    )
    res = EvalRunner(root, completer_factory=lambda _ep: completer, seed=42).run()
    assert (res.status, res.total, res.done, res.failed) == (
        RUN_STATUS_COMPLETED,
        4,
        4,
        0,
    )
    assert completer.call_count == 4

    summary = summarize_eval(root)
    assert summary.candidate_summaries[0].ai_scored_items == 2
    assert summary.candidate_summaries[1].ai_scored_items == 1

    second_completer = _ScriptedCompleter([])
    res2 = EvalRunner(root, completer_factory=lambda _ep: second_completer).run()
    assert (res2.status, res2.total, second_completer.call_count) == (
        RUN_STATUS_COMPLETED,
        0,
        0,
    )

    force_completer = _ScriptedCompleter(
        [
            '{"准确性": 4, "无幻觉": true, "理由": "重评"}',
            '{"准确性": 4, "无幻觉": true, "理由": "重评"}',
            '{"winner": "tie", "理由": "平局"}',
            '{"准确性": 4, "无幻觉": true, "理由": "重评"}',
        ]
    )
    res3 = EvalRunner(root, completer_factory=lambda _ep: force_completer).run(
        force=True
    )
    assert (res3.total, res3.done) == (4, 4)


def test_runner_stop_and_item_failure_and_retry(
    tmp_path: Path, temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """协作停止置 interrupted；瞬态错误退避重试；永久错误计入 failed 且继续执行。"""
    monkeypatch.setattr("dataset_factory.eval.runner._BACKOFF_BASE_SECONDS", 0.001)
    root, judge_id = _prepare_workdir(tmp_path)
    save_eval_config(
        root,
        EvalConfig(
            candidates=[1, 2],
            judge_strategy_id=judge_id,
            mode=MODE_DIMENSION,
            dimensions=[DimensionSpec(name="准确性", kind=KIND_SCORE5)],
        ),
    )

    completer = _ScriptedCompleter(
        [
            LLMTimeoutError("timeout"),
            '{"准确性": 5, "理由": "重试成功"}',
            LLMBadRequestError("bad request"),
            '{"准确性": 4, "理由": "正常"}',
        ]
    )
    res = EvalRunner(root, completer_factory=lambda _ep: completer).run()
    assert (res.status, res.total, res.done, res.failed) == (
        RUN_STATUS_COMPLETED,
        3,
        2,
        1,
    )

    stop_event = threading.Event()
    stop_completer = _ScriptedCompleter(['{"准确性": 5, "理由": "第一条"}'])

    def _on_progress(st: object) -> None:
        if getattr(st, "done", 0) >= 1:
            stop_event.set()

    res_stop = EvalRunner(
        root,
        completer_factory=lambda _ep: stop_completer,
        stop_event=stop_event,
        on_progress=_on_progress,
    ).run(force=True)
    assert (res_stop.status, res_stop.done) == (RUN_STATUS_INTERRUPTED, 1)


def test_runner_occupied_lock_raises(tmp_path: Path, temp_data_root: Path) -> None:
    """已有运行锁时直接抛 EvalRunOccupiedError。"""
    root, judge_id = _prepare_workdir(tmp_path)
    save_eval_config(
        root,
        EvalConfig(
            candidates=[1],
            judge_strategy_id=judge_id,
            mode=MODE_DIMENSION,
            dimensions=[DimensionSpec(name="准确性", kind=KIND_SCORE5)],
        ),
    )
    store = EvalStore(root, ensure_dir=True)
    held = threading.Event()
    release = threading.Event()

    def _holder() -> None:
        lock = store.acquire_run_lock(operation="other")
        try:
            held.set()
            release.wait(timeout=5)
        finally:
            lock.release()

    worker = threading.Thread(target=_holder)
    worker.start()
    assert held.wait(timeout=5)
    try:
        with pytest.raises(EvalRunOccupiedError):
            EvalRunner(root, completer_factory=lambda _ep: _ScriptedCompleter([])).run()
    finally:
        release.set()
        worker.join(timeout=5)


def test_runner_lock_acquired_callback(tmp_path: Path, temp_data_root: Path) -> None:
    """确认 on_lock_acquired 回调被调用。"""
    root, judge_id = _prepare_workdir(tmp_path)
    save_eval_config(
        root,
        EvalConfig(
            candidates=[1],
            judge_strategy_id=judge_id,
            mode=MODE_DIMENSION,
            dimensions=[DimensionSpec(name="准确性", kind=KIND_SCORE5)],
        ),
    )
    acquired = False

    def _mark() -> None:
        nonlocal acquired
        acquired = True

    def _factory(_ep: EndpointConfig) -> _ScriptedCompleter:
        return _ScriptedCompleter(
            ['{"准确性": 5, "理由": "ok1"}', '{"准确性": 4, "理由": "ok2"}']
        )

    res = EvalRunner(root, completer_factory=_factory, on_lock_acquired=_mark).run()
    assert acquired is True
    assert res.done == 2
