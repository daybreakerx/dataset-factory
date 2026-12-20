"""并发回归测试：锁实例共享、跨进程写锁的两两互斥，以及「同线程不得自锁」这条缺陷的哨兵。

这一批属**缺陷修复**而非纯重构（Windows + filelock 3.32 实测：同一线程拿两个不同
``FileLock`` 实例去锁同一个文件，第二个 ``acquire()`` 连 3 秒都拿不到）。因此判据不是
「跑起来不报错」，而是四件事都能被机器看见：

1. 同线程在同一把锁上嵌套进入 → 必须能过（走可重入计数，而不是自锁到超时）；
2. 两个线程争同一把锁 → 必须串行（临界区里的计数器不允许交错）；
3. 技能文件并发保存受锁保护、另一个写者长期持锁时超时报可操作的忙；
4. 技能与工作目录的写锁共用同一份注册表（同一把物理锁全进程一个实例）。
"""

from __future__ import annotations

import ast
import threading
from pathlib import Path

import pytest

from dataset_factory._locks import shared_file_lock
from dataset_factory.skills import create_skill, read_skill_file, save_skill_file
from dataset_factory.skills import store as skill_store
from dataset_factory.skills.errors import SkillError
from dataset_factory.workdir.locks import StateLock

LOCK_TIMEOUT = 20.0


def test_nested_acquire_on_same_path_does_not_self_lock(tmp_path: Path) -> None:
    """同线程在同一锁文件上嵌套进入：靠共享实例的可重入计数通过，不自锁。"""
    target = tmp_path / "same.lock"
    outer = shared_file_lock(target)

    with outer:
        inner = shared_file_lock(tmp_path / "same.lock")
        inner.acquire(timeout=LOCK_TIMEOUT)
        inner.release()

    assert shared_file_lock(target) is outer


def test_two_threads_serialise_on_one_lock(tmp_path: Path) -> None:
    """两个线程争同一把锁：临界区必须串行，计数不丢更新。"""
    lock_path = tmp_path / "counter.lock"
    counter = {"value": 0}
    errors: list[BaseException] = []

    def worker() -> None:
        try:
            for _ in range(40):
                with shared_file_lock(lock_path).acquire(timeout=LOCK_TIMEOUT):
                    seen = counter["value"]
                    threading.Event().wait(0.001)
                    counter["value"] = seen + 1
        except BaseException as exc:  # noqa: BLE001 - 线程里的异常带回主线程断言
            errors.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(LOCK_TIMEOUT * 4)

    assert not errors
    assert counter["value"] == 160


def test_skills_share_the_registry(tmp_path: Path, temp_data_root: Path) -> None:
    """各域取同一把物理锁 → 同一个实例（各自新建实例的写法正是自锁来源）。"""
    first_lock = tmp_path / "shared-name.edit.lock"
    second_lock = tmp_path / "shared-skill.edit.lock"

    first = shared_file_lock(first_lock)
    second = shared_file_lock(first_lock)
    other = shared_file_lock(second_lock)

    assert first is second
    assert first is not other
    assert shared_file_lock is skill_store.shared_file_lock


def test_skill_lock_reports_busy_when_another_writer_holds_it(
    temp_data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """另一个写者长期持锁：本方超时即报可操作的忙，且不改磁盘内容。"""
    created = create_skill("locked-skill", body="原版内容")
    original = read_skill_file(created.id, "SKILL.md")
    lock_path = temp_data_root / "skills" / f".{created.id}.edit.lock"
    acquired = threading.Event()
    release = threading.Event()

    def holder() -> None:
        with shared_file_lock(lock_path).acquire(timeout=LOCK_TIMEOUT):
            acquired.set()
            release.wait(LOCK_TIMEOUT)

    thread = threading.Thread(target=holder)
    thread.start()
    assert acquired.wait(LOCK_TIMEOUT)
    monkeypatch.setattr("dataset_factory.skills.store._EDIT_LOCK_TIMEOUT_SECONDS", 0.2)
    try:
        with pytest.raises(SkillError, match="正在保存"):
            save_skill_file(
                created.id,
                "SKILL.md",
                original.replace("原版内容", "新版内容"),
                original_content=original,
            )
    finally:
        release.set()
        thread.join(LOCK_TIMEOUT)

    assert "原版内容" in read_skill_file(created.id, "SKILL.md")


def test_only_the_registry_constructs_file_locks() -> None:
    """除注册表本身，产品代码里不许再出现 `FileLock(...)` 构造（按 AST 认，不误伤文档）。

    自建实例就是这次自锁缺陷的来源；这条静态守卫把它挡在源码层。
    """
    src = Path(__file__).resolve().parents[1] / "src" / "dataset_factory"
    offenders: list[str] = []
    for path in src.rglob("*.py"):
        if path.name == "_locks.py":
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = getattr(func, "id", None) or getattr(func, "attr", None)
            if name == "FileLock":
                offenders.append(f"{path.relative_to(src)}:{node.lineno}")

    assert offenders == []


def test_state_lock_is_reentrant_in_one_thread(tmp_path: Path) -> None:
    """工作目录状态锁的既有姿势不回退：同线程嵌套仍然只在最外层真正持锁。"""
    dsf = tmp_path / ".dsf"
    dsf.mkdir()
    outer = StateLock(dsf)
    inner = StateLock(dsf)

    outer.acquire()
    try:
        # 内层是「另一个实例、同一把物理锁、同一线程」——旧写法在这里必失败（自锁）。
        inner.acquire()
        inner.release()
    finally:
        outer.release()
