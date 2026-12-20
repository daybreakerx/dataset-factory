"""单元测试：strategies 数据域（库 CRUD / 引用健康度 / 快照装配 / 批次生命周期）。

库落数据根（temp_data_root 隔离）；批次落 tmp_path 工作目录的 .dsf/。
"""

from __future__ import annotations

import hashlib
import json
import threading
from pathlib import Path

import pytest

from dataset_factory.llm import create_config, delete_config, list_configs
from dataset_factory.runs.journal import run_dirs_for_batch
from dataset_factory.skills import get_skill, import_skill
from dataset_factory.strategies import (
    BatchEntry,
    BatchNotFoundError,
    StrategyError,
    StrategyNameError,
    StrategyNotFoundError,
    StrategyRefsError,
    add_exclusions,
    apply_library_strategy,
    copy_strategy,
    create_batch,
    create_strategy,
    current_strategy_id,
    delete_batch,
    delete_strategy,
    get_batch,
    get_strategy,
    list_batches,
    list_strategies,
    missing_refs,
    parse_seq,
    read_snapshot,
    rebind_strategy,
    remove_exclusions,
    set_batch_active,
    set_current_strategy,
    strategy_content_hash,
    update_batch,
    update_strategy,
)
from dataset_factory.workdir import WorkdirStore

_FIXTURE_PACK = Path(__file__).parent / "fixtures" / "skill-pack"
_SKILL_NAME = "example-caption-skill"
_PROMPT_BODY = "你是打标器"


@pytest.fixture
def workdir(tmp_path: Path) -> Path:
    """一个真实存在的临时工作目录。"""
    target = tmp_path / "photos"
    target.mkdir()
    return target


@pytest.fixture
def assets(temp_data_root: Path) -> None:
    """预置一套可引用的资产：端点配置 + 提示词 + Skill（golden 包）。"""
    create_config("main", "https://api.example.com/v1", "test-model", api_key=None)
    import_skill(_FIXTURE_PACK)


def _sha(text: str) -> str:
    """测试内独立计算 SHA-256（不读实现代码，防两侧共用同一假设）。"""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _endpoint_ref(name: str) -> str:
    """按显示名取端点配置的稳定 ID（fixture 里建的唯一名）。"""
    return next(info.id for info in list_configs() if info.name == name)


# --------------------------------------------------------------------------
# 策略库
# --------------------------------------------------------------------------


def test_create_returns_entry_with_stable_identity(assets: None) -> None:
    """新建库策略：ID 随机分配、时间戳就位、Skill 引用保序。"""
    entry = create_strategy(
        name=" 详细描述A ",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
        description="第一套",
    )

    assert entry.id
    assert entry.name == "详细描述A"
    assert entry.created_at
    assert entry.updated_at
    assert get_strategy(entry.id).id == entry.id


def test_create_rejects_missing_reference(assets: None) -> None:
    """引用的端点不存在 → StrategyRefsError（创建时 fail fast）。"""
    with pytest.raises(StrategyRefsError, match="不存在"):
        create_strategy(
            name="坏策略",
            endpoint_id="没有的端点",
            prompt_body=_PROMPT_BODY,
            skill_ids=[],
        )


def test_create_rejects_blank_name(assets: None) -> None:
    """空名字（含纯空白）→ StrategyNameError。"""
    with pytest.raises(StrategyNameError):
        create_strategy(
            name="  ", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
        )


def test_list_sorted_by_name(assets: None) -> None:
    """列表按显示名排序（同名按 ID 稳定序）。"""
    create_strategy(
        name="B套", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    create_strategy(
        name="A套", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )

    assert [entry.name for entry in list_strategies()] == ["A套", "B套"]


def test_get_unknown_id_raises_not_found(assets: None) -> None:
    """查不存在的库策略 → StrategyNotFoundError（404 档）。"""
    with pytest.raises(StrategyNotFoundError):
        get_strategy("no-such-id")


def test_update_replaces_all_fields(assets: None) -> None:
    """整条更新（策略页「保存」）：组合与元数据整体替换。"""
    entry = create_strategy(
        name="旧名", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )

    updated = update_strategy(
        entry.id,
        name="新名",
        endpoint_id="main",
        prompt_body="另一套正文",
        skill_ids=[_SKILL_NAME],
        description="改过",
    )

    assert updated.name == "新名"
    assert updated.prompt_body == "另一套正文"
    assert updated.skill_ids == [get_skill(_SKILL_NAME).id]
    assert updated.description == "改过"


def test_rebind_updates_only_provided_refs(assets: None) -> None:
    """重新指定：只动提供的引用位，其余保持不变。"""
    create_config("backup", "https://api.example.com/v2", "test-model-2", api_key=None)
    entry = create_strategy(
        name="策略",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )

    rebound = rebind_strategy(entry.id, endpoint_id="backup")

    assert rebound.endpoint_id == _endpoint_ref("backup")
    assert rebound.prompt_body == _PROMPT_BODY
    assert rebound.skill_ids == [get_skill(_SKILL_NAME).id]


def test_copy_derives_new_id_same_content(assets: None) -> None:
    """复制一份：新 ID、组合原样（允许重名所以名字不变）。"""
    source = create_strategy(
        name="原版",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )

    clone = copy_strategy(source.id)

    assert clone.id != source.id
    assert clone.name == source.name
    assert clone.prompt_body == source.prompt_body
    assert clone.skill_ids == source.skill_ids


def test_delete_removes_entry(assets: None) -> None:
    """删除库策略；重复删除报不存在。"""
    entry = create_strategy(
        name="待删", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )

    delete_strategy(entry.id)

    assert list_strategies() == []
    with pytest.raises(StrategyNotFoundError):
        delete_strategy(entry.id)


def test_current_pointer_roundtrip(assets: None) -> None:
    """「当前使用策略」指针：未设置返回 None；设置后回读一致且不混入策略清单。"""
    entry = create_strategy(
        name="甲", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )

    assert current_strategy_id() is None
    set_current_strategy(entry.id)

    assert current_strategy_id() == entry.id
    # 指针件与策略清单隔离：set 之后 list_strategies 仍只有策略本身一条。
    assert [item.id for item in list_strategies()] == [entry.id]


def test_set_current_pointer_requires_existing_strategy(assets: None) -> None:
    """设置指针指向不存在的策略：StrategyNotFoundError（指针只指向现存在的策略）。"""
    with pytest.raises(StrategyNotFoundError):
        set_current_strategy("s_missing")


def test_delete_strategy_clears_current_pointer(assets: None) -> None:
    """删除当前使用的策略：指针一并清除（删除不再有前置拦截，指针不留悬空）。"""
    entry = create_strategy(
        name="甲", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    set_current_strategy(entry.id)

    delete_strategy(entry.id)

    assert current_strategy_id() is None


def test_delete_other_strategy_keeps_pointer(assets: None) -> None:
    """删除别的策略：当前指针不动。"""
    kept = create_strategy(
        name="保留", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    other = create_strategy(
        name="其他", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    set_current_strategy(kept.id)

    delete_strategy(other.id)

    assert current_strategy_id() == kept.id


def test_health_turns_unavailable_when_endpoint_deleted(assets: None) -> None:
    """引用的端点被删 → 健康度现查为不可用，missing_refs 用快照名给可读原因。"""
    entry = create_strategy(
        name="策略",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )
    delete_config("main")

    problems = missing_refs(get_strategy(entry.id))

    assert problems == ["端点配置「main」不存在"]


def test_rebind_restores_health(assets: None) -> None:
    """置灰 → 重新指定 → 恢复可用（处置闭环）。"""
    create_config("backup", "https://api.example.com/v2", "test-model-2", api_key=None)
    entry = create_strategy(
        name="策略", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    delete_config("main")
    assert missing_refs(get_strategy(entry.id))

    rebind_strategy(entry.id, endpoint_id="backup")

    assert missing_refs(get_strategy(entry.id)) == []


def test_corrupted_library_file_degrades_to_damaged_entry(
    temp_data_root: Path, assets: None
) -> None:
    """库文件损坏 → 列表降级出损坏条目（id/名 = 文件名去 .json），其余条目不受影响。"""
    entry = create_strategy(
        name="好策略", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    strategies_dir = temp_data_root / "strategies"
    (strategies_dir / "broken.json").write_text("{not json", encoding="utf-8")

    entries = list_strategies()

    assert [item.name for item in entries] == ["broken", "好策略"]
    broken = entries[0]
    assert broken.damaged is True
    assert broken.id == "broken"
    healthy = entries[1]
    assert healthy.damaged is False
    assert healthy.id == entry.id


def test_get_strategy_still_fails_loud_on_corrupted_file(
    temp_data_root: Path, assets: None
) -> None:
    """单条读取对损坏文件仍 fail loud（列表降级不改单条语义）。"""
    strategies_dir = temp_data_root / "strategies"
    strategies_dir.mkdir(exist_ok=True)
    (strategies_dir / "broken.json").write_text("{not json", encoding="utf-8")

    with pytest.raises(StrategyError, match="损坏"):
        get_strategy("broken")


def test_delete_corrupted_file_by_name_succeeds(
    temp_data_root: Path, assets: None
) -> None:
    """损坏文件的删除路径按文件名删、不读内容（界面删除损坏条目的程序路）。"""
    strategies_dir = temp_data_root / "strategies"
    strategies_dir.mkdir(exist_ok=True)
    broken = strategies_dir / "broken.json"
    broken.write_text("{not json", encoding="utf-8")

    delete_strategy("broken")

    assert not broken.exists()
    assert list_strategies() == []


# --------------------------------------------------------------------------
# 引用名快照（存名机制）
# --------------------------------------------------------------------------


def test_create_writes_ref_name_snapshot(assets: None) -> None:
    """保存策略时把各引用当时的显示名写进文件（引用名快照，与引用位一一对应）。"""
    entry = create_strategy(
        name="快照",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )

    stored = get_strategy(entry.id)

    assert stored.endpoint_name == "main"
    assert stored.skill_names == [get_skill(_SKILL_NAME).name]


def test_missing_ref_message_uses_snapshot_name(assets: None) -> None:
    """引用缺失后名字无处现查：缺失描述改用快照名指认（不再显示裸 ID）。"""
    entry = create_strategy(
        name="快照",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )
    delete_config("main")

    problems = missing_refs(get_strategy(entry.id))

    assert problems == ["端点配置「main」不存在"]


def test_legacy_file_without_snapshot_falls_back_to_ref_id(
    temp_data_root: Path, assets: None
) -> None:
    """旧文件缺快照字段：缺失描述回退显示裸 ID；下次保存自动补全快照。"""
    entry = create_strategy(
        name="旧文件", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    path = temp_data_root / "strategies" / f"{entry.id}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    for key in ("endpoint_name", "skill_names"):
        data.pop(key, None)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    delete_config("main")
    stored = get_strategy(entry.id)
    assert stored.endpoint_name == ""
    assert missing_refs(stored) == [f"端点配置「{stored.endpoint_id}」不存在"]

    # 下次保存自动补全：先恢复同名资产（更新要求引用现存在），再走整条更新。
    create_config("main", "https://api.example.com/v1", "test-model", api_key=None)
    update_strategy(
        entry.id,
        name="旧文件",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )

    refilled = get_strategy(entry.id)
    assert refilled.endpoint_name == "main"


def test_copy_carries_snapshot(assets: None) -> None:
    """复制派生：引用名快照随内容一并带走。"""
    source = create_strategy(
        name="原版",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )

    clone = copy_strategy(source.id)

    assert clone.endpoint_name == source.endpoint_name
    assert clone.skill_names == source.skill_names


# --------------------------------------------------------------------------
# 快照装配 + 批次生命周期
# --------------------------------------------------------------------------


def test_scratch_batch_creates_snapshot_and_state(workdir: Path, assets: None) -> None:
    """从零配置新建批次：快照全文落盘、state.json 记录、产物计数为 0。"""
    entry = create_batch(
        workdir,
        name="第一套",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
    )

    assert entry.seq == 1
    assert entry.snapshot == "s1.json"
    assert list_batches(workdir) == [entry]
    assert not list(workdir.glob("s1__*.txt"))

    snapshot = read_snapshot(workdir, 1)
    assert snapshot.prompt["name"] == "第一套"
    assert snapshot.prompt["body"] == _PROMPT_BODY
    assert snapshot.prompt["sha256"] == _sha(_PROMPT_BODY)
    assert snapshot.endpoint["name"] == "main"
    assert snapshot.endpoint["base_url"] == "https://api.example.com/v1"
    assert snapshot.skills[0]["name"] == _SKILL_NAME
    assert snapshot.source is None


def test_seq_increments_and_never_reused(workdir: Path, assets: None) -> None:
    """序号只增不复用：删掉 s2 后新建的是 s3（历史记录里的 s2 不混淆）。"""
    create_batch(
        workdir,
        name="一",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    second = create_batch(
        workdir,
        name="二",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    delete_batch(workdir, second.seq)

    create_batch(
        workdir,
        name="三",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )

    assert [batch.seq for batch in list_batches(workdir)] == [1, 3]


def test_concurrent_create_batches_allocate_distinct_seqs(
    workdir: Path, assets: None
) -> None:
    """并发建批（Web 与 CLI 各建一个）：序号不撞、两个批次都登记在册（状态锁收口）。"""
    barrier = threading.Barrier(2)
    results: list[BatchEntry] = []
    errors: list[Exception] = []

    def create(name: str) -> None:
        try:
            barrier.wait(5)
            results.append(
                create_batch(
                    workdir,
                    name=name,
                    description="",
                    endpoint_id="main",
                    prompt_body=_PROMPT_BODY,
                    skill_ids=[],
                )
            )
        except Exception as exc:  # noqa: BLE001 — 线程内兜底收集，主线程断言
            errors.append(exc)

    threads = [threading.Thread(target=create, args=(n,)) for n in ("甲", "乙")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(15)

    assert errors == []
    assert sorted(entry.seq for entry in results) == [1, 2]
    assert [entry.seq for entry in list_batches(workdir)] == [1, 2]
    assert {entry.name for entry in list_batches(workdir)} == {"甲", "乙"}


def test_concurrent_update_batches_keep_both_changes(
    workdir: Path, assets: None
) -> None:
    """并发改两个批次的名字（丢更新场景）：两个改动都落盘，谁也不覆盖谁。"""
    first = create_batch(
        workdir,
        name="一",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    second = create_batch(
        workdir,
        name="二",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    barrier = threading.Barrier(2)
    errors: list[Exception] = []

    def rename(seq: int, name: str) -> None:
        try:
            barrier.wait(5)
            update_batch(workdir, seq, name=name)
        except Exception as exc:  # noqa: BLE001 — 线程内兜底收集，主线程断言
            errors.append(exc)

    threads = [
        threading.Thread(target=rename, args=(first.seq, "一改")),
        threading.Thread(target=rename, args=(second.seq, "二改")),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(15)

    assert errors == []
    names = {entry.seq: entry.name for entry in list_batches(workdir)}
    assert names == {first.seq: "一改", second.seq: "二改"}


def test_apply_library_records_copy_on_apply_source(
    workdir: Path, assets: None
) -> None:
    """应用库策略：快照记来源（库 ID + 应用时刻组合哈希），名称沿用库策略。"""
    library_entry = create_strategy(
        name="库里的策略",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[_SKILL_NAME],
        description="说明文字",
    )

    entry = apply_library_strategy(workdir, library_entry.id)

    assert entry.name == "库里的策略"
    assert entry.description == "说明文字"
    snapshot = read_snapshot(workdir, entry.seq)
    assert snapshot.source is not None
    assert snapshot.source["strategy_id"] == library_entry.id
    expected_hash = strategy_content_hash(get_strategy(library_entry.id))
    assert snapshot.source["strategy_sha256"] == expected_hash


def test_apply_library_with_missing_ref_rejected(workdir: Path, assets: None) -> None:
    """置灰策略不可应用（引用缺失 → StrategyRefsError）。"""
    library_entry = create_strategy(
        name="会失效的策略", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    delete_config("main")

    with pytest.raises(StrategyRefsError, match="不可应用"):
        apply_library_strategy(workdir, library_entry.id)


def test_library_edits_do_not_affect_applied_batch(workdir: Path, assets: None) -> None:
    """copy-on-apply 隔离：库端换引用 / 删提示词，已应用批次快照原样。"""
    library_entry = create_strategy(
        name="策略", endpoint_id="main", prompt_body=_PROMPT_BODY, skill_ids=[]
    )
    entry = apply_library_strategy(workdir, library_entry.id)
    before = read_snapshot(workdir, entry.seq)

    update_strategy(
        library_entry.id,
        name="策略",
        endpoint_id="main",
        prompt_body="库端改了正文",
        skill_ids=[],
    )

    after = read_snapshot(workdir, entry.seq)
    assert after.prompt["body"] == before.prompt["body"] == _PROMPT_BODY


def test_update_batch_metadata_keeps_snapshot(workdir: Path, assets: None) -> None:
    """只改名称 / 描述：快照不动（改显示别名不牵动内容）。"""
    entry = create_batch(
        workdir,
        name="旧名",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    before = read_snapshot(workdir, entry.seq)

    updated = update_batch(workdir, entry.seq, name="新名", description="备注")

    assert updated.name == "新名"
    assert updated.description == "备注"
    after = read_snapshot(workdir, entry.seq)
    assert after.built_at == before.built_at


def test_hide_and_unhide_batch(workdir: Path, assets: None) -> None:
    """停用 / 召回：active 翻转，列表仍含停用批次（设置页要能召回）。"""
    entry = create_batch(
        workdir,
        name="策略",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )

    hidden = set_batch_active(workdir, entry.seq, active=False)
    assert hidden.active is False
    assert [batch.seq for batch in list_batches(workdir)] == [entry.seq]

    restored = set_batch_active(workdir, entry.seq, active=True)
    assert restored.active is True


def test_delete_batch_removes_products_and_snapshot(
    workdir: Path, assets: None
) -> None:
    """删除批次：产物 txt + 快照 + state 记录 + 排除名单一并移除，返回产物数。"""
    entry = create_batch(
        workdir,
        name="策略",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    (workdir / "s1__cat_001.txt").write_text("产物", encoding="utf-8")
    (workdir / "s1__clip_001.txt").write_text("产物2", encoding="utf-8")
    add_exclusions(workdir, entry.seq, ["cat_001"])

    count = delete_batch(workdir, entry.seq)

    assert count == 2
    assert list_batches(workdir) == []
    assert not (workdir / ".dsf" / "strategies" / "s1.json").exists()
    state = WorkdirStore(workdir).read_state()
    assert state.get("exclusions", {}) == {}
    with pytest.raises(BatchNotFoundError):
        get_batch(workdir, entry.seq)


def test_delete_batch_removes_files_before_committing_state(
    workdir: Path, assets: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """删批先删附属文件、后提交登记（2026-10-09 用户裁）：失败现场看得见、重删幂等。

    旧顺序（先提交状态再删文件）留下的「批次已不在登记、盘上还有产物」是用户看不见
    的窟窿——`preview_cleanup` 判孤立只看主干在不在素材集合里，不认批次登记。
    """
    entry = create_batch(
        workdir,
        name="策略",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    product = workdir / "s1__cat_001.txt"
    product.write_text("产物", encoding="utf-8")
    original_unlink = Path.unlink

    def _busy_product(self: Path, missing_ok: bool = False) -> None:
        if self.suffix == ".txt":
            raise PermissionError("产物被别的程序占用")
        original_unlink(self, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "unlink", _busy_product)

    with pytest.raises(PermissionError):
        delete_batch(workdir, entry.seq)

    monkeypatch.undo()

    assert [batch.seq for batch in list_batches(workdir)] == [entry.seq]
    assert product.exists()

    delete_batch(workdir, entry.seq)

    assert list_batches(workdir) == []
    assert not product.exists()


def test_delete_batch_quarantains_run_records_of_that_batch(
    workdir: Path, assets: None
) -> None:
    """删批次把本批运行记录整份移入可恢复暂存（不硬删），没被点名的记录不动。"""
    entry = create_batch(
        workdir,
        name="策略",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    store = WorkdirStore(workdir)
    mine = store.runs_dir / "20261012-010000-aaaaaa"
    others = store.runs_dir / "20261012-020000-bbbbbb"
    mine.mkdir(parents=True)
    others.mkdir(parents=True)
    (mine / "run.json").write_text('{"batch": 1}', encoding="utf-8")
    (others / "run.json").write_text('{"batch": 2}', encoding="utf-8")

    deleted = delete_batch(
        workdir, entry.seq, run_dirs=run_dirs_for_batch(store.runs_dir, entry.seq)
    )

    assert deleted == 0
    assert not mine.exists()
    assert others.is_dir()
    staged = [
        member.read_text(encoding="utf-8")
        for member in (workdir / ".dsf" / "trash").rglob("run.json")
    ]
    assert staged == ['{"batch": 1}']
    assert list_batches(workdir) == []


def test_parse_seq_strict_format() -> None:
    """sN 解析：严格 s + 正整数；不合法一律按不存在处理（404 档）。"""
    assert parse_seq("s12") == 12
    for bad in ("1", "s", "sx", "s0", "s-1", "s 1"):
        with pytest.raises(BatchNotFoundError):
            parse_seq(bad)


def test_library_id_shape_guard(assets: None) -> None:
    """ID 形状校验：路径穿越形状（../、分隔符等）一律按不存在处理（404 档）。"""
    for bad in ("../x", "a/b", "a\\b", ".", "..", "a b"):
        with pytest.raises(StrategyNotFoundError):
            get_strategy(bad)


def test_seq_never_wraps_after_deletes(workdir: Path, assets: None) -> None:
    """序号计数只增不减：连删高序号批次后新建不复用（删除路径不把计数写回去）。"""
    for name in ("一", "二", "三"):
        create_batch(
            workdir,
            name=name,
            description="",
            endpoint_id="main",
            prompt_body=_PROMPT_BODY,
            skill_ids=[],
        )
    delete_batch(workdir, 3)
    delete_batch(workdir, 2)

    fourth = create_batch(
        workdir,
        name="四",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )

    assert fourth.seq == 4


def test_exclusions_dedupe_and_remove(workdir: Path, assets: None) -> None:
    """排除名单：加入幂等去重、撤销移出、批次间互不干扰。"""
    first = create_batch(
        workdir,
        name="一",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )
    second = create_batch(
        workdir,
        name="二",
        description="",
        endpoint_id="main",
        prompt_body=_PROMPT_BODY,
        skill_ids=[],
    )

    added = add_exclusions(workdir, first.seq, ["cat_001", "cat_001", "dog_001"])

    assert added == ["cat_001", "dog_001"]
    assert add_exclusions(workdir, second.seq, ["clip_001"]) == ["clip_001"]

    assert remove_exclusions(workdir, first.seq, ["cat_001"]) == ["dog_001"]
    assert remove_exclusions(workdir, second.seq, ["clip_001"]) == []
