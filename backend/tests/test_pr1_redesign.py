"""PR 1 重构专项测试：自动迁移、内置默认策略、技能写接口、试标临时端点/规则总结、评测低分阈值与复查闭环。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from dataset_factory.api import create_app
from dataset_factory.cli.main import app as cli_app
from dataset_factory.eval import (
    DEFAULT_LOW_SCORE_THRESHOLD,
    DimensionSpec,
    EvalConfig,
    record_item_review,
    record_manual_score,
    save_eval_config,
    summarize_eval,
)
from dataset_factory.labeling import LabelingEngine
from dataset_factory.llm import create_config
from dataset_factory.skills import (
    list_skill_files,
    read_skill_file,
    save_skill_file,
)
from dataset_factory.strategies import (
    create_batch,
    create_strategy,
    get_strategy,
    list_strategies,
    migrate_legacy_prompts_and_strategies,
    seed_builtin_strategies,
)
from dataset_factory.workdir import WorkdirRegistry, import_assets

from .conftest import FakeCompleter

runner = CliRunner()


def test_legacy_prompts_and_strategies_auto_migration_is_idempotent(
    temp_data_root: Path,
) -> None:
    """旧 prompts/ 与 prompt_id 策略自动迁移到内嵌 prompt_body，备份原目录且幂等。"""
    ep = create_config("main", "https://api.example.com/v1", "test-model", api_key=None)
    prompts_dir = temp_data_root / "prompts"
    strategies_dir = temp_data_root / "strategies"
    prompts_dir.mkdir(parents=True, exist_ok=True)
    strategies_dir.mkdir(parents=True, exist_ok=True)

    # 1. 被策略引用的旧提示词
    (prompts_dir / "p_used.md").write_text(
        "---\nname: 详细描述\ndescription: 通用\n---\n你是专业打标助手。\n",
        encoding="utf-8",
    )
    # 2. 孤立旧提示词（未被任何策略引用）
    (prompts_dir / "p_orphan.md").write_text(
        "---\nname: 极简风格\ndescription: 简短\n---\n只输出一句简短描述。\n",
        encoding="utf-8",
    )
    # 3. 引用 p_used 的旧策略
    (strategies_dir / "s_legacy.json").write_text(
        json.dumps(
            {
                "id": "s_legacy",
                "name": "旧策略",
                "description": "待迁移",
                "endpoint_id": ep,
                "prompt_id": "p_used",
                "skill_ids": [],
                "created_at": "2026-01-01T00:00:00+00:00",
                "updated_at": "2026-01-01T00:00:00+00:00",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    report = migrate_legacy_prompts_and_strategies()

    assert report.migrated is True
    assert report.strategies_updated == 1
    assert report.orphan_prompts_converted == 1
    assert report.backup_dir is not None
    assert (temp_data_root / ".migration-backup" / "prompts" / "p_used.md").is_file()
    assert (
        temp_data_root / ".migration-backup" / "strategies" / "s_legacy.json"
    ).is_file()
    assert not prompts_dir.exists()

    migrated = get_strategy("s_legacy")
    assert migrated.prompt_body == "你是专业打标助手。"
    all_entries = list_strategies()
    assert len(all_entries) == 2
    orphan = next(item for item in all_entries if item.name == "极简风格")
    assert orphan.prompt_body == "只输出一句简短描述。"
    assert orphan.endpoint_id == ep

    # 二次调用严格幂等：不重迁移、不重复建孤立策略
    second = migrate_legacy_prompts_and_strategies()
    assert second.migrated is False
    assert len(list_strategies()) == 2


def test_seed_builtin_strategies_creates_default_once(temp_data_root: Path) -> None:
    """首次启动且策略库为空时播种默认内置策略，二次调用幂等。"""
    seeded_first = seed_builtin_strategies()
    assert seeded_first
    entries = list_strategies()
    assert len(entries) >= 1
    assert entries[0].prompt_body.strip() != ""

    seeded_second = seed_builtin_strategies()
    assert seeded_second == 0
    assert len(list_strategies()) == len(entries)


def test_skill_create_and_reference_file_lifecycle_api_and_cli(
    tmp_path: Path, temp_data_root: Path
) -> None:
    """POST /api/skills 新建技能、PUT 新建参考文件、DELETE 删除参考文件（禁止删 SKILL.md）。"""
    client = TestClient(create_app(frontend_dir=tmp_path))

    created = client.post(
        "/api/skills",
        json={
            "name": "人像规范",
            "description": "摄影打标",
            "body": "# 规则\n保持客观",
        },
    )
    assert created.status_code == 201
    sid = created.json()["id"]
    assert created.json()["name"] == "人像规范"

    # 新建 references/lighting.md
    saved = client.put(
        f"/api/skills/{sid}/files/references/lighting.md",
        json={"content": "# 光影规范\n自然光优先", "original_content": ""},
    )
    assert saved.status_code == 200
    assert read_skill_file(sid, "references/lighting.md") == "# 光影规范\n自然光优先"

    # 禁止删除主入口 SKILL.md
    forbid = client.delete(f"/api/skills/{sid}/files/SKILL.md")
    assert forbid.status_code == 400

    # 删除参考文件成功
    deleted = client.delete(f"/api/skills/{sid}/files/references/lighting.md")
    assert deleted.status_code == 204
    assert all(f.path != "references/lighting.md" for f in list_skill_files(sid))

    # CLI 对等命令：dsf skill add & dsf skill rm-file
    cli_add = runner.invoke(
        cli_app, ["skill", "add", "CLI技能", "--desc", "测试", "--body", "正文"]
    )
    assert cli_add.exit_code == 0, cli_add.stderr
    save_skill_file("CLI技能", "references/a.md", "ref", original_content="")
    cli_rm = runner.invoke(
        cli_app, ["skill", "rm-file", "CLI技能", "references/a.md", "--yes"]
    )
    assert cli_rm.exit_code == 0, cli_rm.stderr


def test_trial_endpoint_override_and_summarize_rule(
    tmp_path: Path, temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """试标支持按 strategy_id 继承配置、临时切换 endpoint_id（不改策略）与提炼规则写入。"""
    ep_default = create_config(
        "default-ep", "https://api.example.com/v1", "model-a", api_key=None
    )
    ep_temp = create_config(
        "temp-ep", "https://api.example.com/v2", "model-b", api_key=None
    )
    strategy = create_strategy(
        name="产品图策略",
        endpoint_id=ep_default,
        prompt_body="描述产品主体。",
        skill_ids=[],
    )

    used_endpoints: list[str] = []
    completer = FakeCompleter(["图注结果", "- 禁止出现模糊主观形容词"])

    def fake_build_engine(endpoint_id: str) -> LabelingEngine:
        used_endpoints.append(endpoint_id)
        model_name = "model-b" if endpoint_id == ep_temp else "model-a"
        return LabelingEngine(completer, model_name)

    monkeypatch.setattr(
        "dataset_factory.api.routes_labeling.build_engine", fake_build_engine
    )
    client = TestClient(create_app(frontend_dir=tmp_path))

    # 1. 临时切换 endpoint_id 试标
    resp = client.post(
        "/api/label",
        json={
            "strategy_id": strategy.id,
            "endpoint_id": ep_temp,
            "instruction": "试标这张",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["caption"] == "图注结果"
    assert body["model"] == "model-b"
    assert used_endpoints == [ep_temp]
    # 策略本身绑定的默认端点未被改动
    assert get_strategy(strategy.id).endpoint_id == ep_default

    # 会话快照里助手消息携带 model
    snap = client.get(f"/api/sessions/{body['session_id']}").json()
    assert snap["messages"][-1]["model"] == "model-b"

    # 2. 规则总结接口
    rule_resp = client.post(
        "/api/label/summarize-rule",
        json={
            "strategy_id": strategy.id,
            "session_id": body["session_id"],
            "instruction": "不要用模糊的主观词",
        },
    )
    assert rule_resp.status_code == 200, rule_resp.text
    assert rule_resp.json()["rule"] == "禁止出现模糊主观形容词"
    assert rule_resp.json()["model"] == "model-a"


def test_eval_low_score_threshold_and_review_workflow(
    tmp_path: Path, temp_data_root: Path
) -> None:
    """评测低分阈值 + 复查/采用版本/备注持久化、汇总计数与清空闭环。"""
    ep = create_config("main", "https://api.example.com/v1", "judge-m", api_key=None)
    judge = create_strategy(
        name="裁判", endpoint_id=ep, prompt_body="你是裁判", skill_ids=[]
    )
    root = tmp_path / "work"
    root.mkdir()
    (root / "a.jpg").write_bytes(b"img-a")
    (root / "b.jpg").write_bytes(b"img-b")
    entry = WorkdirRegistry.register(root)
    import_assets(root)

    create_batch(
        root,
        name="批1",
        description="",
        endpoint_id=ep,
        prompt_body="p1",
        skill_ids=[],
    )
    create_batch(
        root,
        name="批2",
        description="",
        endpoint_id=ep,
        prompt_body="p2",
        skill_ids=[],
    )
    (root / "s1__a.txt").write_text("caption a1", encoding="utf-8")
    (root / "s2__a.txt").write_text("caption a2", encoding="utf-8")
    (root / "s1__b.txt").write_text("caption b1", encoding="utf-8")
    (root / "s2__b.txt").write_text("caption b2", encoding="utf-8")

    cfg = EvalConfig(
        candidates=[1, 2],
        judge_strategy_id=judge.id,
        mode="both",
        dimensions=[DimensionSpec(name="准确性", kind="score5")],
        low_score_threshold=4.0,
    )
    saved_cfg = save_eval_config(root, cfg)
    assert saved_cfg.low_score_threshold == 4.0
    assert DEFAULT_LOW_SCORE_THRESHOLD == 3.5

    # a 得 3 分（低于 4.0 阈值），b 得 5 分
    record_manual_score(
        root, kind="dimension", item="a", batch_seq=1, scores={"准确性": 3}
    )
    record_manual_score(
        root, kind="dimension", item="b", batch_seq=1, scores={"准确性": 5}
    )

    summary_before = summarize_eval(root)
    assert summary_before.low_score_count == 1
    assert summary_before.pending_review_count == 1
    assert summary_before.reviewed_count == 0

    # 通过 HTTP PUT /eval/reviews 复查并采用 s2
    client = TestClient(create_app(frontend_dir=tmp_path))
    rev = client.put(
        f"/api/workdirs/{entry.id}/eval/reviews",
        json={"item": "a", "reviewed": True, "adopted_seq": 2, "note": "s2 更准确"},
    )
    assert rev.status_code == 200, rev.text
    assert rev.json()["reviewed"] is True
    assert rev.json()["adopted_seq"] == 2
    assert rev.json()["note"] == "s2 更准确"

    summary_after = summarize_eval(root)
    assert summary_after.reviewed_count == 1
    assert summary_after.adopted_count == 1
    assert summary_after.pending_review_count == 0
    item_a = next(i for i in summary_after.items if i.item == "a")
    assert item_a.low_score is True
    assert item_a.reviewed is True
    assert item_a.adopted_seq == 2

    # CLI dsf eval review
    cli_rev = runner.invoke(
        cli_app,
        [
            "eval",
            "review",
            str(root),
            "--item",
            "b",
            "--reviewed",
            "--adopt",
            "1",
            "--note",
            "CLI复查",
        ],
    )
    assert cli_rev.exit_code == 0, cli_rev.stderr
    assert json.loads(cli_rev.stdout)["adopted_seq"] == 1

    # 核心函数校验：record_item_review 清空 human 时同步清掉 reviews
    record_item_review(root, item="a", reviewed=False, adopted_seq=None, note="")
    cleared = client.delete(f"/api/workdirs/{entry.id}/eval/results?source=human")
    assert cleared.status_code == 200
    assert summarize_eval(root).reviewed_count == 0
