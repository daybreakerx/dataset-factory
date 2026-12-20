"""策略快照：把组合清单在「应用时刻」装配成内容全文（copy-on-apply 的落点）。

快照 = 批次自包含的根基：存完整内容副本不存引用——库里的策略 / Skill 之后被编辑
或删除，本批照样按快照重跑。

结构保持兼容：端点（ID / 显示名 / base_url / 模型名 / 生成参数）+ 基础提示词块
（id / name / body / sha256，由策略自身直接填充）+ 启用 Skill 全文（带文件级冻结）
+ 各自内容哈希 + 快照时间 + 工具版本号；库应用来源由批次侧附加。
"""

from __future__ import annotations

import hashlib
from dataclasses import asdict, dataclass, field
from importlib.metadata import PackageNotFoundError, version
from typing import Any, cast

from .._fs import canonical_sha256
from ..llm.endpoints import (
    SUPPORTED_API_FORMAT,
    config_info,
    read_config_data,
    validated_request_params,
)
from ..skills.store import (
    get_skill,
    list_skill_files,
    read_skill,
    read_skill_file,
)

__all__ = ["StrategySnapshot", "build_snapshot", "tool_version"]


def tool_version() -> str:
    """工具版本号（可编辑安装也能查到发行元数据；查不到降级 unknown）。"""
    try:
        return version("dataset-factory")
    except PackageNotFoundError:
        return "unknown"


def _sha256_text(text: str) -> str:
    """文本内容哈希（UTF-8 字节的 SHA-256）。"""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@dataclass
class StrategySnapshot:
    """一套策略的应用时刻全文快照。"""

    endpoint: dict[str, Any]
    prompt: dict[str, Any]
    skills: list[dict[str, Any]] = field(default_factory=lambda: list[dict[str, Any]]())
    built_at: str = ""
    tool_version: str = ""
    source: dict[str, Any] | None = None

    def to_json(self) -> dict[str, Any]:
        """序列化为落盘 JSON（人可读、原子写由调用方负责）。"""
        return asdict(self)

    @classmethod
    def from_json(cls, data: object) -> StrategySnapshot:
        """从落盘 JSON 还原（形状不对 fail loud，抛 ValueError 由调用方翻译）。"""
        if not isinstance(data, dict):
            raise ValueError("快照文件形状不对：顶层不是对象")  # noqa: TRY004
        record = cast("dict[str, Any]", data)
        try:
            return cls(
                endpoint=cast("dict[str, Any]", record["endpoint"]),
                prompt=cast("dict[str, Any]", record["prompt"]),
                skills=[
                    cast("dict[str, Any]", item)
                    for item in cast("list[object]", record["skills"])
                ],
                built_at=str(record["built_at"]),
                tool_version=str(record["tool_version"]),
                source=cast("dict[str, Any] | None", record.get("source")),
            )
        except (KeyError, TypeError) as exc:
            raise ValueError(f"快照文件缺少字段或类型不对：{exc}") from exc


def build_snapshot(
    endpoint_id: str,
    prompt_body: str,
    skill_ids: list[str],
    *,
    built_at: str,
    prompt_id: str = "",
    prompt_name: str = "",
    source: dict[str, Any] | None = None,
) -> StrategySnapshot:
    """把组合清单装配成快照：现读端点配置 / Skill 全文并记哈希，提示词由调用方直接传入。

    Args:
        endpoint_id: 端点配置 ID（endpoints/<id>/）。
        prompt_body: 基础提示词正文（策略内嵌或从零配置直接提供）。
        skill_ids: 启用 Skill ID 清单（有序）。
        built_at: 快照时刻（UTC ISO，由调用方传入以对齐同批其他时间戳）。
        prompt_id: 快照提示词块的兼容 ID（通常为来源策略 ID 或空串）。
        prompt_name: 快照提示词块的兼容显示名（通常为来源策略名或批次名）。
        source: 库应用来源；从零配置为 None。

    Raises:
        ConfigError: 端点配置缺失或损坏。
        SkillNotFoundError: Skill 不存在。
    """
    config = read_config_data(endpoint_id)
    endpoint_info = config_info(endpoint_id)
    endpoint_id = endpoint_info.id
    endpoint_display = endpoint_info.name
    endpoint_block: dict[str, Any] = {
        "id": endpoint_id,
        "name": endpoint_display,
        "base_url": config["base_url"],
        "model": config["model"],
        "api_format": str(config.get("api_format") or SUPPORTED_API_FORMAT),
        "request_params": validated_request_params(config, endpoint_display),
    }
    endpoint_block["sha256"] = canonical_sha256(
        {
            key: endpoint_block[key]
            for key in ("base_url", "model", "api_format", "request_params")
        }
    )
    prompt_block: dict[str, Any] = {
        "id": prompt_id,
        "name": prompt_name,
        "body": prompt_body,
        "sha256": _sha256_text(prompt_body),
    }
    skill_blocks: list[dict[str, Any]] = []
    for sid in skill_ids:
        meta = get_skill(sid)
        body = read_skill(sid)
        files: list[dict[str, Any]] = []
        for entry in list_skill_files(sid):
            if not entry.previewable:
                continue
            text = read_skill_file(sid, entry.path)
            files.append(
                {"path": entry.path, "body": text, "sha256": _sha256_text(text)}
            )
        skill_blocks.append(
            {
                "id": sid,
                "name": meta.name,
                "body": body,
                "sha256": _sha256_text(body),
                "files": files,
            },
        )
    return StrategySnapshot(
        endpoint=endpoint_block,
        prompt=prompt_block,
        skills=skill_blocks,
        built_at=built_at,
        tool_version=tool_version(),
        source=source,
    )
