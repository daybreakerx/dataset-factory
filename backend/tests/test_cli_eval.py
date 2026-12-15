"""dsf eval CLI 6 个子命令的契约与集成测试。"""

from __future__ import annotations

import json
from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest
from typer.testing import CliRunner

from dataset_factory.cli import app
from dataset_factory.llm import (
    EndpointConfig,
    Message,
    SecretValue,
    StreamDelta,
    create_config,
)
from dataset_factory.prompts import Prompt, save_prompt
from dataset_factory.strategies import create_batch, create_strategy
from dataset_factory.workdir import WorkdirRegistry, import_assets, product_filename

_ONE_PIXEL_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)

runner = CliRunner()


class _ScriptedCompleter:
    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self._idx = 0

    def complete(self, messages: Sequence[Message]) -> str:
        text = self._responses[min(self._idx, len(self._responses) - 1)]
        self._idx += 1
        return text

    def stream(self, messages: Sequence[Message]) -> Iterator[StreamDelta]:
        yield StreamDelta(kind="content", text=self.complete(messages))


def _setup_workdir(tmp_path: Path) -> tuple[Path, str]:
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
    src = tmp_path / "src"
    src.mkdir()
    (src / "img1.png").write_bytes(_ONE_PIXEL_PNG)
    WorkdirRegistry().register(root, title="CLI评测目录")
    import_assets(root, src)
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
    (root / product_filename(1, "img1")).write_text("批次A产物", encoding="utf-8")
    (root / product_filename(2, "img1")).write_text("批次B产物", encoding="utf-8")
    return root, judge.id


def test_cli_eval_full_flow(
    tmp_path: Path, temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """config -> run -> status -> score -> summary(文本+JSON) -> reset 全流程。"""
    root, judge_id = _setup_workdir(tmp_path)

    # 1. config 查看默认 + 写入配置
    res_get = runner.invoke(app, ["eval", "config", str(root)])
    assert res_get.exit_code == 0
    assert json.loads(res_get.stdout)["candidates"] == []

    cfg_payload = json.dumps(
        {
            "candidates": [1, 2],
            "judge_strategy_id": judge_id,
            "mode": "both",
            "dimensions": [
                {"name": "准确性", "kind": "score5"},
                {"name": "无幻觉", "kind": "binary"},
            ],
        },
        ensure_ascii=False,
    )
    res_set = runner.invoke(app, ["eval", "config", str(root), "--json", cfg_payload])
    assert res_set.exit_code == 0
    assert json.loads(res_set.stdout)["candidates"] == [1, 2]

    # 2. run + status
    completer = _ScriptedCompleter(
        [
            '{"准确性": 4, "无幻觉": true, "理由": "A"}',
            '{"准确性": 5, "无幻觉": true, "理由": "B"}',
            '{"winner": "B", "理由": "B更好"}',
        ]
    )

    def _make_completer(_ep: EndpointConfig) -> _ScriptedCompleter:
        return completer

    monkeypatch.setattr(
        "dataset_factory.eval.runner.build_completer",
        _make_completer,
    )
    res_run = runner.invoke(app, ["eval", "run", str(root)])
    assert res_run.exit_code == 0
    run_out = json.loads(res_run.stdout)
    assert run_out["status"] == "completed"
    assert run_out["done"] == 3

    res_status = runner.invoke(app, ["eval", "status", str(root)])
    assert res_status.exit_code == 0
    assert json.loads(res_status.stdout)["status"] == "completed"

    # 3. score（维度打分 + 两两对比）
    res_dim = runner.invoke(
        app,
        [
            "eval",
            "score",
            str(root),
            "--item",
            "img1",
            "--batch",
            "1",
            "--scores",
            '{"准确性": 5, "无幻觉": true}',
            "--reason",
            "人工确认",
        ],
    )
    assert res_dim.exit_code == 0
    assert json.loads(res_dim.stdout)["source"] == "human"

    res_pair = runner.invoke(
        app,
        [
            "eval",
            "score",
            str(root),
            "--item",
            "img1",
            "--pair-a",
            "1",
            "--pair-b",
            "2",
            "--winner",
            "tie",
        ],
    )
    assert res_pair.exit_code == 0
    assert json.loads(res_pair.stdout)["winner"] == "tie"

    # 4. summary（文本模式 + --json 模式）
    res_sum_text = runner.invoke(app, ["eval", "summary", str(root)])
    assert res_sum_text.exit_code == 0
    assert "s1 批次A" in res_sum_text.stdout
    assert "s2 批次B" in res_sum_text.stdout

    res_sum_json = runner.invoke(app, ["eval", "summary", str(root), "--json"])
    assert res_sum_json.exit_code == 0
    sum_data = json.loads(res_sum_json.stdout)
    assert len(sum_data["candidate_summaries"]) == 2
    assert len(sum_data["items"]) == 1

    # 5. reset：非交互缺 --yes 返回退出码 2；带 --yes 正常清空
    res_no_yes = runner.invoke(app, ["eval", "reset", str(root), "--source", "human"])
    assert res_no_yes.exit_code == 2

    res_reset_human = runner.invoke(
        app, ["eval", "reset", str(root), "--source", "human", "--yes"]
    )
    assert res_reset_human.exit_code == 0
    assert json.loads(res_reset_human.stdout) == {"source": "human", "removed": 2}

    res_reset_all = runner.invoke(app, ["eval", "reset", str(root), "--yes"])
    assert res_reset_all.exit_code == 0
    assert json.loads(res_reset_all.stdout) == {"source": "all", "removed": 3}


def test_cli_eval_argument_errors(tmp_path: Path, temp_data_root: Path) -> None:
    """非法 JSON、混用参数、非法 source 均返回用法错误（退出码 2）。"""
    root, _ = _setup_workdir(tmp_path)

    bad_cfg = runner.invoke(app, ["eval", "config", str(root), "--json", "{bad"])
    assert bad_cfg.exit_code == 2

    mix_score = runner.invoke(
        app,
        [
            "eval",
            "score",
            str(root),
            "--item",
            "img1",
            "--batch",
            "1",
            "--scores",
            '{"准确性": 5}',
            "--pair-a",
            "1",
            "--pair-b",
            "2",
            "--winner",
            "a",
        ],
    )
    assert mix_score.exit_code == 2

    empty_score = runner.invoke(app, ["eval", "score", str(root), "--item", "img1"])
    assert empty_score.exit_code == 2

    bad_source = runner.invoke(
        app, ["eval", "reset", str(root), "--source", "invalid", "--yes"]
    )
    assert bad_source.exit_code == 2
