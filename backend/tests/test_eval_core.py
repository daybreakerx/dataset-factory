"""eval 核心单元测试：配置校验、三文件存储、锁互斥、崩溃自愈、人工打分与实时汇总。"""

from __future__ import annotations

import json
import threading
from pathlib import Path

import pytest

from dataset_factory.eval import (
    KIND_BINARY,
    KIND_SCORE5,
    MODE_BOTH,
    MODE_DIMENSION,
    MODE_PAIRWISE,
    RUN_STATUS_IDLE,
    RUN_STATUS_INTERRUPTED,
    RUN_STATUS_RUNNING,
    DimensionScoreRecord,
    DimensionSpec,
    EvalConfig,
    EvalConfigCorruptedError,
    EvalConfigError,
    EvalDataCorruptedError,
    EvalRunOccupiedError,
    EvalRunStatus,
    EvalStore,
    PairwiseScoreRecord,
    clear_eval_results,
    default_eval_config,
    read_eval_config,
    read_eval_run_status,
    record_manual_score,
    save_eval_config,
    summarize_eval,
    validate_config,
)
from dataset_factory.llm import SecretValue, create_config
from dataset_factory.prompts import Prompt, save_prompt
from dataset_factory.strategies import create_batch, create_strategy
from dataset_factory.workdir import WorkdirRegistry, product_filename

_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _setup_workdir(
    tmp_path: Path, *, with_judge: bool = True
) -> tuple[Path, str | None]:
    """创建隔离工作目录、2 个打标批次、2 张图片与可选裁判策略。"""
    ep_id = create_config(
        "裁判端点", "http://127.0.0.1:9999/v1", "mock-judge", SecretValue("test-key")
    )
    prompt_id = save_prompt(
        Prompt(name="裁判提示词", description="", body="请严格打分")
    )
    strategy = create_strategy(
        name="默认策略", endpoint_id=ep_id, prompt_id=prompt_id, skill_ids=[]
    )
    root = tmp_path / "wd"
    root.mkdir()
    (root / "img1.png").write_bytes(_TINY_PNG)
    (root / "img2.png").write_bytes(_TINY_PNG)
    WorkdirRegistry().register(root, title="测试目录")
    create_batch(
        root,
        name="批次一",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    create_batch(
        root,
        name="批次二",
        description="",
        endpoint_id=ep_id,
        prompt_id=prompt_id,
        skill_ids=[],
    )
    (root / product_filename(1, "img1")).write_text("批次一的图1描述", encoding="utf-8")
    (root / product_filename(2, "img1")).write_text("批次二的图1描述", encoding="utf-8")
    (root / product_filename(1, "img2")).write_text("批次一的图2描述", encoding="utf-8")
    return root, (strategy.id if with_judge else None)


def test_config_roundtrip_and_default(tmp_path: Path, temp_data_root: Path) -> None:
    """未配置时返回空默认配置；合法配置保存后可无损读回。"""
    root, judge_id = _setup_workdir(tmp_path)
    assert read_eval_config(root) == default_eval_config()
    assert read_eval_run_status(root).status == RUN_STATUS_IDLE

    cfg = EvalConfig(
        candidates=[1, 2],
        judge_strategy_id=judge_id,
        mode=MODE_BOTH,
        dimensions=[
            DimensionSpec(name="准确性", kind=KIND_SCORE5),
            DimensionSpec(name="无幻觉", kind=KIND_BINARY),
        ],
    )
    save_eval_config(root, cfg)
    assert read_eval_config(root) == cfg


def test_config_validation_rules(tmp_path: Path, temp_data_root: Path) -> None:
    """校验聚合各类规则与引用错误。"""
    root, _ = _setup_workdir(tmp_path)
    bad = EvalConfig(
        candidates=[1, 1, 99],
        judge_strategy_id="sMISSING",
        mode=MODE_BOTH,
        dimensions=[
            DimensionSpec(name="理由", kind=KIND_SCORE5),
            DimensionSpec(name="准确性", kind=KIND_SCORE5),
            DimensionSpec(name="准确性", kind=KIND_BINARY),
            DimensionSpec(name="  ", kind=KIND_SCORE5),
        ],
    )
    with pytest.raises(EvalConfigError) as exc_info:
        validate_config(bad, root, require_judge=True)
    msg = str(exc_info.value)
    assert "重复" in msg
    assert "s99" in msg
    assert "保留字" in msg
    assert "sMISSING" in msg

    with pytest.raises(EvalConfigError, match="至少需要 2 个候选批次"):
        validate_config(
            EvalConfig(candidates=[1], mode=MODE_PAIRWISE, dimensions=[]), root
        )

    with pytest.raises(EvalConfigError, match="至少需要 1 个评测维度"):
        validate_config(
            EvalConfig(candidates=[1], mode=MODE_DIMENSION, dimensions=[]), root
        )

    with pytest.raises(EvalConfigError, match="裁判策略"):
        validate_config(
            EvalConfig(
                candidates=[],
                judge_strategy_id=None,
                mode=MODE_DIMENSION,
                dimensions=[DimensionSpec(name="准确性", kind=KIND_SCORE5)],
            ),
            root,
            require_judge=True,
        )


def test_corrupted_files_fail_loud(tmp_path: Path, temp_data_root: Path) -> None:
    """config.json / scores.jsonl / run.json 损坏时显式抛出对应异常。"""
    root, _ = _setup_workdir(tmp_path)
    store = EvalStore(root, ensure_dir=True)

    store.config_file.write_text("{bad json", encoding="utf-8")
    with pytest.raises(EvalConfigCorruptedError):
        store.read_config()

    store.config_file.write_text("[]", encoding="utf-8")
    with pytest.raises(EvalConfigCorruptedError):
        store.read_config()

    store.run_file.write_text("{bad", encoding="utf-8")
    with pytest.raises(EvalDataCorruptedError):
        store.read_run_status()

    store.run_file.write_text(json.dumps({"status": "unknown"}), encoding="utf-8")
    with pytest.raises(EvalDataCorruptedError):
        store.read_run_status()

    store.scores_file.write_text("not-json\n", encoding="utf-8")
    with pytest.raises(EvalDataCorruptedError):
        store.read_scores()

    store.scores_file.write_text(
        json.dumps({"kind": "weird", "source": "ai", "item": "img1"}) + "\n",
        encoding="utf-8",
    )
    with pytest.raises(EvalDataCorruptedError):
        store.read_scores()


def test_run_status_zombie_self_heal(tmp_path: Path, temp_data_root: Path) -> None:
    """run.json 为 running 但无进程持锁时，读取自动自愈为 interrupted。"""
    root, _ = _setup_workdir(tmp_path)
    store = EvalStore(root, ensure_dir=True)
    store.write_run_status(
        EvalRunStatus(
            status=RUN_STATUS_RUNNING,
            total=10,
            done=3,
            started_at="2026-12-15T00:00:00Z",
        )
    )
    healed = store.read_run_status()
    assert healed.status == RUN_STATUS_INTERRUPTED
    assert healed.done == 3
    assert healed.error is not None


def test_lock_blocks_config_and_clear(tmp_path: Path, temp_data_root: Path) -> None:
    """运行锁被占用时，保存配置与清空结果均拒绝并抛出 EvalRunOccupiedError。"""
    root, judge_id = _setup_workdir(tmp_path)
    cfg = EvalConfig(
        candidates=[1],
        judge_strategy_id=judge_id,
        mode=MODE_DIMENSION,
        dimensions=[DimensionSpec(name="准确性", kind=KIND_SCORE5)],
    )
    store = EvalStore(root, ensure_dir=True)
    held = threading.Event()
    release = threading.Event()

    def _holder() -> None:
        lock = store.acquire_run_lock(operation="test-hold")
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
            save_eval_config(root, cfg)
        with pytest.raises(EvalRunOccupiedError):
            clear_eval_results(root, "all")
    finally:
        release.set()
        worker.join(timeout=5)


def test_manual_score_overwrite_clear_and_summary_projection(
    tmp_path: Path, temp_data_root: Path
) -> None:
    """人工打分、同键覆盖、规范序翻转、读时投影与 AI/人工分离汇总。"""
    root, judge_id = _setup_workdir(tmp_path)
    cfg = EvalConfig(
        candidates=[1, 2],
        judge_strategy_id=judge_id,
        mode=MODE_BOTH,
        dimensions=[
            DimensionSpec(name="准确性", kind=KIND_SCORE5),
            DimensionSpec(name="无幻觉", kind=KIND_BINARY),
        ],
    )
    save_eval_config(root, cfg)

    store = EvalStore(root, ensure_dir=True)
    store.append_score(
        DimensionScoreRecord(
            source="ai",
            item="img1",
            batch_seq=1,
            scores={"准确性": 4, "无幻觉": True},
            reason="AI不错",
            updated_at="2026-12-15T00:00:00Z",
        )
    )
    store.append_score(
        DimensionScoreRecord(
            source="ai",
            item="img1",
            batch_seq=2,
            scores={"准确性": 2, "无幻觉": False},
            reason="AI一般",
            updated_at="2026-12-15T00:00:01Z",
        )
    )
    store.append_score(
        PairwiseScoreRecord(
            source="ai",
            item="img1",
            pair_a=1,
            pair_b=2,
            winner="a",
            reason="批次1更好",
            updated_at="2026-12-15T00:00:02Z",
        )
    )

    record_manual_score(
        root,
        kind="dimension",
        item="img1",
        batch_seq=1,
        scores={"准确性": 3, "无幻觉": False},
        reason="初评",
    )
    record_manual_score(
        root,
        kind="dimension",
        item="img1",
        batch_seq=1,
        scores={"准确性": 5, "无幻觉": True},
        reason="复核改高",
    )
    pair_rec = record_manual_score(
        root,
        kind="pairwise",
        item="img1",
        pair_a=2,
        pair_b=1,
        winner="a",
        reason="批次2更自然",
    )
    assert isinstance(pair_rec, PairwiseScoreRecord)
    assert (pair_rec.pair_a, pair_rec.pair_b, pair_rec.winner) == (1, 2, "b")

    with pytest.raises(EvalConfigError, match="布尔值"):
        record_manual_score(
            root, kind="dimension", item="img1", batch_seq=1, scores={"无幻觉": 5}
        )
    with pytest.raises(EvalConfigError, match="1–5"):
        record_manual_score(
            root, kind="dimension", item="img1", batch_seq=1, scores={"准确性": True}
        )

    summary = summarize_eval(root)
    c1, c2 = summary.candidate_summaries
    assert c1.ai_dimension_avgs == {"准确性": 4.0, "无幻觉": 1.0}
    assert c1.ai_overall_avg == 4.0
    assert c1.human_dimension_avgs == {"准确性": 5.0, "无幻觉": 1.0}
    assert c1.human_overall_avg == 5.0
    assert (c1.ai_wins, c1.ai_losses, c1.ai_ties, c1.ai_win_rate) == (1, 0, 0, 1.0)
    assert (c1.human_wins, c1.human_losses, c1.human_ties, c1.human_win_rate) == (
        0,
        1,
        0,
        0.0,
    )
    assert (c2.human_wins, c2.human_win_rate) == (1, 1.0)
    img1_summary = next(it for it in summary.items if it.item == "img1")
    assert img1_summary.captions[1] == "批次一的图1描述"
    assert img1_summary.human_dimensions[1].reason == "复核改高"

    # 读时投影：改维度类型后旧 int 分数被忽略
    save_eval_config(
        root,
        EvalConfig(
            candidates=[1, 2],
            judge_strategy_id=judge_id,
            mode=MODE_DIMENSION,
            dimensions=[DimensionSpec(name="准确性", kind=KIND_BINARY)],
        ),
    )
    projected = summarize_eval(root)
    assert projected.candidate_summaries[0].ai_dimension_avgs == {}
    assert projected.candidate_summaries[0].ai_overall_avg is None

    assert clear_eval_results(root, "human") == 2
    dims_left, pairs_left = store.read_scores()
    assert all(k[0] == "ai" for k in dims_left)
    assert all(k[0] == "ai" for k in pairs_left)
    assert clear_eval_results(root, "ai") == 3
    assert store.read_scores() == ({}, {})
