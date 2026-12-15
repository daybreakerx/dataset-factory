"""eval 域 HTTP 端点集成测试（8 个极简端点，工作目录直挂 .dsf/eval/）。"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dataset_factory.api import create_app
from dataset_factory.eval import EvalStore
from dataset_factory.llm import (
    EndpointConfig,
    Message,
    SecretValue,
    StreamDelta,
    create_config,
)
from dataset_factory.prompts import Prompt, save_prompt
from dataset_factory.strategies import create_batch, create_strategy
from dataset_factory.workdir import WorkdirRegistry, product_filename

_ONE_PIXEL_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


class _FakeCompleter:
    """可控响应队列，支持用 gate 阻塞以测试并发占锁与停止。"""

    def __init__(
        self,
        responses: list[str],
        *,
        on_call: threading.Event | None = None,
        gate: threading.Event | None = None,
    ) -> None:
        self._responses = list(responses)
        self._on_call = on_call
        self._gate = gate
        self._idx = 0

    def complete(self, messages: Sequence[Message]) -> str:
        if self._on_call is not None:
            self._on_call.set()
        if self._gate is not None:
            self._gate.wait(timeout=5)
        text = self._responses[min(self._idx, len(self._responses) - 1)]
        self._idx += 1
        return text

    def stream(self, messages: Sequence[Message]) -> Iterator[StreamDelta]:
        yield StreamDelta(kind="content", text=self.complete(messages))


def _setup_env(tmp_path: Path) -> tuple[TestClient, str, Path, str]:
    """创建工作目录、2 个候选批次、1 个裁判策略与 TestClient。"""
    ep_id = create_config(
        "judge-ep", "https://api.example.com/v1", "judge-model", SecretValue("k")
    )
    prompt_id = save_prompt(
        Prompt(name="judge-prompt", description="", body="你是裁判。")
    )
    judge = create_strategy(
        name="裁判策略",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )

    root = tmp_path / "wd"
    root.mkdir()
    (root / "img1.png").write_bytes(_ONE_PIXEL_PNG)
    (root / "img2.png").write_bytes(_ONE_PIXEL_PNG)

    entry = WorkdirRegistry().register(root, title="测试目录")
    create_batch(
        root,
        name="批次A",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    create_batch(
        root,
        name="批次B",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    (root / product_filename(1, "img1")).write_text("A对img1的描述", encoding="utf-8")
    (root / product_filename(1, "img2")).write_text("A对img2的描述", encoding="utf-8")
    (root / product_filename(2, "img1")).write_text("B对img1的描述", encoding="utf-8")

    app = create_app(frontend_dir=tmp_path / "__no_frontend__")
    return TestClient(app), entry.id, root, judge.id


def _wait_terminal(
    client: TestClient, wid: str, timeout: float = 5.0
) -> dict[str, object]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        data = client.get(f"/api/workdirs/{wid}/eval/run").json()
        if data["status"] != "running":
            return data
        time.sleep(0.02)
    raise AssertionError("等待评测运行结束超时")


def test_config_read_save_and_validation(tmp_path: Path, temp_data_root: Path) -> None:
    """GET/PUT /config：默认返回空配置、合法配置落盘回读、非法配置 400。"""
    client, wid, _, judge_id = _setup_env(tmp_path)

    default_resp = client.get(f"/api/workdirs/{wid}/eval/config")
    assert default_resp.status_code == 200
    assert default_resp.json()["candidates"] == []

    payload = {
        "candidates": [1, 2],
        "judge_strategy_id": judge_id,
        "mode": "both",
        "dimensions": [
            {"name": "准确性", "kind": "score5"},
            {"name": "无幻觉", "kind": "binary"},
        ],
    }
    saved = client.put(f"/api/workdirs/{wid}/eval/config", json=payload)
    assert saved.status_code == 200
    assert saved.json() == payload
    assert client.get(f"/api/workdirs/{wid}/eval/config").json() == payload

    bad = client.put(
        f"/api/workdirs/{wid}/eval/config",
        json={
            "candidates": [1],
            "judge_strategy_id": judge_id,
            "mode": "pairwise",
            "dimensions": [],
        },
    )
    assert bad.status_code == 400
    assert bad.json()["type"] == "eval-config-invalid"


def test_run_lifecycle_summary_manual_and_reset(
    tmp_path: Path, temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """覆盖 POST/GET /run、GET /summary、PUT /manual-scores、DELETE /results。"""
    client, wid, _, judge_id = _setup_env(tmp_path)
    client.put(
        f"/api/workdirs/{wid}/eval/config",
        json={
            "candidates": [1, 2],
            "judge_strategy_id": judge_id,
            "mode": "both",
            "dimensions": [
                {"name": "准确性", "kind": "score5"},
                {"name": "无幻觉", "kind": "binary"},
            ],
        },
    )

    fake = _FakeCompleter(
        [
            '{"准确性": 4, "无幻觉": true, "理由": "img1-s1"}',
            '{"准确性": 5, "无幻觉": true, "理由": "img1-s2"}',
            '{"winner": "B", "理由": "B更准"}',
            '{"准确性": 3, "无幻觉": false, "理由": "img2-s1"}',
        ]
    )

    def _make_completer(_ep: EndpointConfig) -> _FakeCompleter:
        return fake

    monkeypatch.setattr(
        "dataset_factory.eval.runner.build_completer",
        _make_completer,
    )

    idle = client.get(f"/api/workdirs/{wid}/eval/run")
    assert idle.status_code == 200
    assert idle.json()["status"] == "idle"

    started = client.post(f"/api/workdirs/{wid}/eval/run", json={"force": False})
    assert started.status_code == 202

    final_run = _wait_terminal(client, wid)
    assert final_run["status"] == "completed"
    assert final_run["total"] == 4
    assert final_run["done"] == 4
    assert final_run["failed"] == 0

    # 人工维度打分（StrictBool 不被当成 int，StrictInt 不被当成 bool）
    bad_type = client.put(
        f"/api/workdirs/{wid}/eval/manual-scores",
        json={
            "kind": "dimension",
            "item": "img1",
            "batch_seq": 1,
            "scores": {"准确性": True, "无幻觉": 1},
        },
    )
    assert bad_type.status_code == 400

    manual_dim = client.put(
        f"/api/workdirs/{wid}/eval/manual-scores",
        json={
            "kind": "dimension",
            "item": "img1",
            "batch_seq": 1,
            "scores": {"准确性": 5, "无幻觉": True},
            "reason": "人工复核满分",
        },
    )
    assert manual_dim.status_code == 200
    assert manual_dim.json()["source"] == "human"

    # 人工对比（反序传入 2,1 自动归一化为 1,2 且翻转 winner）
    manual_pair = client.put(
        f"/api/workdirs/{wid}/eval/manual-scores",
        json={
            "kind": "pairwise",
            "item": "img1",
            "pair_a": 2,
            "pair_b": 1,
            "winner": "a",
            "reason": "2更好",
        },
    )
    assert manual_pair.status_code == 200
    assert manual_pair.json()["pair_a"] == 1
    assert manual_pair.json()["pair_b"] == 2
    assert manual_pair.json()["winner"] == "b"

    # 实时汇总
    summary_resp = client.get(f"/api/workdirs/{wid}/eval/summary")
    assert summary_resp.status_code == 200
    summary = summary_resp.json()
    assert len(summary["candidate_summaries"]) == 2
    c1 = next(c for c in summary["candidate_summaries"] if c["batch_seq"] == 1)
    assert c1["ai_overall_avg"] == pytest.approx(3.5)
    assert c1["human_overall_avg"] == pytest.approx(5.0)
    assert c1["ai_wins"] + c1["ai_losses"] == 1
    assert c1["human_losses"] == 1
    assert len(summary["items"]) == 2

    # 按来源清空：仅清 human，AI 保留
    cleared_human = client.delete(
        f"/api/workdirs/{wid}/eval/results", params={"source": "human"}
    )
    assert cleared_human.status_code == 200
    assert cleared_human.json() == {"source": "human", "removed": 2}

    after_human = client.get(f"/api/workdirs/{wid}/eval/summary").json()
    c1_after = next(
        c for c in after_human["candidate_summaries"] if c["batch_seq"] == 1
    )
    assert c1_after["human_scored_items"] == 0
    assert c1_after["ai_scored_items"] == 2

    cleared_all = client.delete(
        f"/api/workdirs/{wid}/eval/results", params={"source": "all"}
    )
    assert cleared_all.status_code == 200
    assert cleared_all.json()["removed"] == 4


def test_run_conflict_stop_and_cross_process_stop(
    tmp_path: Path, temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """并发启动返 409、本进程 stop 返 202 并中止、无运行 stop 返 404、跨进程占锁 stop 返 409。"""
    client, wid, root, judge_id = _setup_env(tmp_path)
    client.put(
        f"/api/workdirs/{wid}/eval/config",
        json={
            "candidates": [1],
            "judge_strategy_id": judge_id,
            "mode": "dimension",
            "dimensions": [{"name": "准确性", "kind": "score5"}],
        },
    )

    # 无运行时停止 -> 404
    not_active = client.post(f"/api/workdirs/{wid}/eval/run/stop")
    assert not_active.status_code == 404
    assert not_active.json()["type"] == "eval-run-not-active"

    # 阻塞运行期间：二次启动 -> 409；停止 -> 202 并中止
    called = threading.Event()
    gate = threading.Event()
    fake = _FakeCompleter(
        ['{"准确性": 4, "理由": "ok"}'],
        on_call=called,
        gate=gate,
    )

    def _make_completer(_ep: EndpointConfig) -> _FakeCompleter:
        return fake

    monkeypatch.setattr(
        "dataset_factory.eval.runner.build_completer",
        _make_completer,
    )

    first = client.post(f"/api/workdirs/{wid}/eval/run")
    assert first.status_code == 202
    assert called.wait(timeout=5)

    second = client.post(f"/api/workdirs/{wid}/eval/run")
    assert second.status_code == 409
    assert second.json()["type"] == "eval-run-occupied"

    stop_resp = client.post(f"/api/workdirs/{wid}/eval/run/stop")
    assert stop_resp.status_code == 202
    gate.set()

    final_run = _wait_terminal(client, wid)
    assert final_run["status"] == "interrupted"

    # 跨进程占锁（不在本进程 registry 中，但文件锁被另一线程持有）-> 409
    store = EvalStore(root, ensure_dir=True)
    held = threading.Event()
    release = threading.Event()

    def _other_proc() -> None:
        lock = store.acquire_run_lock(operation="cli-run")
        try:
            held.set()
            release.wait(timeout=5)
        finally:
            lock.release()

    worker = threading.Thread(target=_other_proc)
    worker.start()
    assert held.wait(timeout=5)
    try:
        cross_stop = client.post(f"/api/workdirs/{wid}/eval/run/stop")
        assert cross_stop.status_code == 409
        assert cross_stop.json()["type"] == "eval-run-occupied"
    finally:
        release.set()
        worker.join(timeout=5)


def test_corrupted_data_returns_409(tmp_path: Path, temp_data_root: Path) -> None:
    """config.json 或 scores.jsonl 损坏时返回 409 problem+json。"""
    client, wid, root, _ = _setup_env(tmp_path)
    store = EvalStore(root, ensure_dir=True)

    store.config_file.write_text("{corrupted", encoding="utf-8")
    resp_cfg = client.get(f"/api/workdirs/{wid}/eval/config")
    assert resp_cfg.status_code == 409
    assert resp_cfg.json()["type"] == "eval-config-corrupted"

    store.config_file.unlink()
    store.scores_file.write_text("{bad jsonl\n", encoding="utf-8")
    resp_data = client.get(f"/api/workdirs/{wid}/eval/summary")
    assert resp_data.status_code == 409
    assert resp_data.json()["type"] == "eval-data-corrupted"
