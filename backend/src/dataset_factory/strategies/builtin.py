"""产品内置的默认策略（开箱可用）——替代原 prompts/builtin.py。

首次空库启动时由 `seed_builtin_strategies` 播种默认策略；播种是一次性的
（标记文件落盘后不再触发），用户之后可自由修改 / 删除内置策略，不会被覆盖或复活。
播种前会先触发旧数据自动迁移：若已有迁移过来的策略则不再重复播种。
"""

from __future__ import annotations

import json
import secrets
from dataclasses import asdict, dataclass
from pathlib import Path

from .._clock import now_iso
from .._fs import atomic_write_text, data_root
from ..llm.endpoints import list_configs
from .migration import migrate_legacy_prompts_and_strategies

__all__ = [
    "BUILTIN_STRATEGIES",
    "BUILTIN_STRATEGY_VERSION",
    "DEFAULT_PROMPT_BODY",
    "BuiltinStrategySpec",
    "seed_builtin_strategies",
]

#: 内置预置集合的版本：写进播种标记文件。
BUILTIN_STRATEGY_VERSION = "1"

_LIBRARY_DIR_NAME = "strategies"
_SEED_MARKER_NAME = ".builtin-seeded"
_STRATEGY_ID_LENGTH = 11

DEFAULT_PROMPT_BODY = "\n".join(
    [
        "请为这张图片写一段用于 LoRA 训练的画面描述（caption）。",
        "",
        "要求：",
        "- 客观描述画面中可见的内容，不臆测画外信息；",
        "- 覆盖主体、动作、服装、构图、光影与画面风格；",
        "- 用三到五句自然连贯的话书写，不分点、不加标题、不输出任何多余说明。",
    ]
)


@dataclass(frozen=True)
class BuiltinStrategySpec:
    """内置默认策略规格。"""

    name: str
    description: str
    prompt_body: str


BUILTIN_STRATEGIES: tuple[BuiltinStrategySpec, ...] = (
    BuiltinStrategySpec(
        name="详细描述",
        description="通用主力——三到五句自然语言详细描述，覆盖主体到光影风格。",
        prompt_body=DEFAULT_PROMPT_BODY,
    ),
)


def _library_dir() -> Path:
    return data_root() / _LIBRARY_DIR_NAME


def _generate_id() -> str:
    return "s" + secrets.token_urlsafe(8)[: _STRATEGY_ID_LENGTH - 1]


def seed_builtin_strategies() -> int:
    """首次空库时播种内置默认策略（一次性、幂等）。

    先触发旧版提示词与策略自动迁移；若迁移后策略库已非空，则仅写播种标记、不额外插入。

    Returns:
        本次新写入的内置策略条数。
    """
    migrate_legacy_prompts_and_strategies()

    library_dir = _library_dir()
    marker = library_dir / _SEED_MARKER_NAME
    if marker.is_file():
        try:
            if marker.read_text(encoding="utf-8").strip() == BUILTIN_STRATEGY_VERSION:
                return 0
        except OSError:
            pass

    library_dir.mkdir(parents=True, exist_ok=True)
    existing_json = [p for p in library_dir.glob("*.json") if p.is_file()]
    if existing_json:
        atomic_write_text(marker, BUILTIN_STRATEGY_VERSION + "\n")
        return 0

    configs = list_configs()
    default_endpoint_id = configs[0].id if configs else ""
    default_endpoint_name = configs[0].name if configs else ""
    now = now_iso()

    created = 0
    for spec in BUILTIN_STRATEGIES:
        sid = _generate_id()
        while (library_dir / f"{sid}.json").exists():
            sid = _generate_id()
        payload: dict[str, object] = {
            "id": sid,
            "name": spec.name,
            "description": spec.description,
            "endpoint_id": default_endpoint_id,
            "prompt_body": spec.prompt_body,
            "skill_ids": [],
            "endpoint_name": default_endpoint_name,
            "skill_names": [],
            "created_at": now,
            "updated_at": now,
            "damaged": False,
        }
        atomic_write_text(
            library_dir / f"{sid}.json",
            json.dumps(payload, ensure_ascii=False, indent=2),
        )
        created += 1

    atomic_write_text(marker, BUILTIN_STRATEGY_VERSION + "\n")
    return created


def builtin_specs_as_dicts() -> list[dict[str, str]]:
    """导出内置规格列表（供诊断或测试查阅）。"""
    return [asdict(spec) for spec in BUILTIN_STRATEGIES]
