"""一次性幂等自动迁移：旧版独立提示词库（prompts/）与 prompt_id 策略 → 策略内嵌 prompt_body。

迁移流程：
1. 检测数据根下是否存在旧 `prompts/` 目录或含 `prompt_id` / `prompt`（且缺 `prompt_body`）的策略文件；
   若均不存在则直接跳过（零写操作）。
2. 先将现有 `prompts/` 与 `strategies/` 备份到 `data_root() / ".migration-backup"`（已存在备份时不覆盖）。
3. 读取旧 `prompts/*.md`（兼容 YAML frontmatter 与无 frontmatter 的纯正文），按 ID 与显示名建立索引。
4. 遍历旧策略文件：根据 `prompt_id` / `prompt` 拷贝正文到 `prompt_body`，移除 `prompt_id`、`prompt`、`prompt_name`，
   并记录该提示词已被引用。
5. 将未被任何策略引用的孤立提示词各自转为一条新策略（绑定当前首个可用端点，`skill_ids=[]`）。
6. 迁移完成后移除旧 `prompts/` 目录（原始备份保留在 `.migration-backup/prompts`），确保后续加载幂等零开销。
"""

from __future__ import annotations

import json
import secrets
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import cast

import yaml

from .._clock import now_iso
from .._fs import atomic_write_text, data_root
from ..llm.endpoints import list_configs

__all__ = ["MigrationReport", "migrate_legacy_prompts_and_strategies"]

_PROMPTS_DIR_NAME = "prompts"
_STRATEGIES_DIR_NAME = "strategies"
_BACKUP_DIR_NAME = ".migration-backup"
_STRATEGY_ID_LENGTH = 11
_DELIMITER = "---"


@dataclass(frozen=True)
class _LegacyPrompt:
    """从旧 prompts/<id>.md 解析出的提示词条目。"""

    id: str
    name: str
    description: str
    body: str


@dataclass(frozen=True)
class MigrationReport:
    """单次自动迁移的执行结果。"""

    migrated: bool
    strategies_updated: int = 0
    orphan_prompts_converted: int = 0
    backup_dir: Path | None = None


def _parse_legacy_prompt_file(path: Path) -> _LegacyPrompt | None:
    """宽容解析一份旧版提示词 Markdown 文件（损坏文件返回 None、不阻断整批迁移）。"""
    try:
        raw = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    normalized = raw.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.splitlines(keepends=True)
    name = path.stem
    description = ""
    body = normalized

    if lines and lines[0].strip() == _DELIMITER:
        end = next(
            (i for i in range(1, len(lines)) if lines[i].strip() == _DELIMITER),
            None,
        )
        if end is not None:
            front_text = "".join(lines[1:end])
            body = "".join(lines[end + 1 :]).lstrip("\n")
            try:
                parsed: object = yaml.safe_load(front_text)
            except yaml.YAMLError:
                parsed = None
            if isinstance(parsed, dict):
                meta = cast("dict[object, object]", parsed)
                raw_name = meta.get("name")
                raw_desc = meta.get("description")
                if isinstance(raw_name, str) and raw_name.strip():
                    name = raw_name.strip()
                if isinstance(raw_desc, str):
                    description = raw_desc.strip()

    return _LegacyPrompt(
        id=path.stem,
        name=name,
        description=description,
        body=body.rstrip("\n"),
    )


def _needs_strategy_migration(path: Path) -> bool:
    """判断单个策略 JSON 是否为含 prompt_id / prompt 的旧格式。"""
    try:
        data: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return False
    if not isinstance(data, dict):
        return False
    record = cast("dict[str, object]", data)
    return "prompt_body" not in record and ("prompt_id" in record or "prompt" in record)


def _backup_legacy_dirs(root: Path, prompts_dir: Path, strategies_dir: Path) -> Path:
    """将旧目录备份到 data_root()/.migration-backup（不覆盖已有备份）。"""
    backup_root = root / _BACKUP_DIR_NAME
    if backup_root.exists():
        # 已存在历史备份时落到带时间戳后缀的子目录，绝不覆盖旧备份。
        stamp = now_iso().replace(":", "").replace("-", "").replace(".", "")
        backup_root = root / f"{_BACKUP_DIR_NAME}-{stamp}"
    backup_root.mkdir(parents=True, exist_ok=True)
    if prompts_dir.is_dir():
        shutil.copytree(prompts_dir, backup_root / _PROMPTS_DIR_NAME)
    if strategies_dir.is_dir():
        shutil.copytree(strategies_dir, backup_root / _STRATEGIES_DIR_NAME)
    return backup_root


def _generate_strategy_id(strategies_dir: Path) -> str:
    sid = "s" + secrets.token_urlsafe(8)[: _STRATEGY_ID_LENGTH - 1]
    while (strategies_dir / f"{sid}.json").exists():
        sid = "s" + secrets.token_urlsafe(8)[: _STRATEGY_ID_LENGTH - 1]
    return sid


def migrate_legacy_prompts_and_strategies() -> MigrationReport:
    """检测并一次性迁移旧 prompts/ 与 prompt_id 策略到内嵌 prompt_body 格式。

    幂等安全：无旧数据时零写操作直接返回；迁移前完整备份至 `.migration-backup/`。
    """
    root = data_root()
    prompts_dir = root / _PROMPTS_DIR_NAME
    strategies_dir = root / _STRATEGIES_DIR_NAME

    has_legacy_prompts = prompts_dir.is_dir()
    legacy_strategy_files = (
        [
            path
            for path in sorted(strategies_dir.glob("*.json"))
            if path.is_file() and _needs_strategy_migration(path)
        ]
        if strategies_dir.is_dir()
        else []
    )
    if not has_legacy_prompts and not legacy_strategy_files:
        return MigrationReport(migrated=False)

    backup_dir = _backup_legacy_dirs(root, prompts_dir, strategies_dir)

    legacy_prompts: list[_LegacyPrompt] = []
    prompt_by_id: dict[str, _LegacyPrompt] = {}
    prompts_by_name: dict[str, list[_LegacyPrompt]] = {}
    if has_legacy_prompts:
        for md_path in sorted(prompts_dir.glob("*.md")):
            if not md_path.is_file() or md_path.name.startswith("."):
                continue
            parsed = _parse_legacy_prompt_file(md_path)
            if parsed is None:
                continue
            legacy_prompts.append(parsed)
            prompt_by_id[parsed.id] = parsed
            prompts_by_name.setdefault(parsed.name, []).append(parsed)

    def _lookup_prompt(ref: object) -> _LegacyPrompt | None:
        if not isinstance(ref, str) or not ref:
            return None
        if ref in prompt_by_id:
            return prompt_by_id[ref]
        matches = prompts_by_name.get(ref)
        if matches and len(matches) == 1:
            return matches[0]
        return None

    referenced_ids: set[str] = set()
    strategies_updated = 0
    for path in legacy_strategy_files:
        try:
            raw_obj: object = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            continue
        if not isinstance(raw_obj, dict):
            continue
        record = dict(cast("dict[str, object]", raw_obj))
        ref = record.get("prompt_id") or record.get("prompt")
        matched = _lookup_prompt(ref)
        if matched is not None:
            record["prompt_body"] = matched.body
            referenced_ids.add(matched.id)
        else:
            record["prompt_body"] = ""
        record.pop("prompt_id", None)
        record.pop("prompt", None)
        record.pop("prompt_name", None)
        atomic_write_text(path, json.dumps(record, ensure_ascii=False, indent=2))
        strategies_updated += 1

    orphan_converted = 0
    orphan_prompts = [p for p in legacy_prompts if p.id not in referenced_ids]
    if orphan_prompts:
        strategies_dir.mkdir(parents=True, exist_ok=True)
        configs = list_configs()
        default_ep_id = configs[0].id if configs else ""
        default_ep_name = configs[0].name if configs else ""
        now = now_iso()
        for prompt in orphan_prompts:
            sid = _generate_strategy_id(strategies_dir)
            payload: dict[str, object] = {
                "id": sid,
                "name": prompt.name,
                "description": prompt.description,
                "endpoint_id": default_ep_id,
                "prompt_body": prompt.body,
                "skill_ids": [],
                "endpoint_name": default_ep_name,
                "skill_names": [],
                "created_at": now,
                "updated_at": now,
                "damaged": False,
            }
            atomic_write_text(
                strategies_dir / f"{sid}.json",
                json.dumps(payload, ensure_ascii=False, indent=2),
            )
            orphan_converted += 1

    if has_legacy_prompts:
        shutil.rmtree(prompts_dir, ignore_errors=True)

    return MigrationReport(
        migrated=True,
        strategies_updated=strategies_updated,
        orphan_prompts_converted=orphan_converted,
        backup_dir=backup_dir,
    )
