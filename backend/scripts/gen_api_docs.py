"""从 OpenAPI 契约生成 MkDocs 接口文档。

用法（在 backend/ 目录下）::

    uv run python scripts/gen_api_docs.py            # 生成 docs/api/*.md
    uv run python scripts/gen_api_docs.py --check    # 只检查文档是否与契约同步

为什么生成：接口事实来自 openapi.json（前后端契约唯一来源），文档只是它的视图；
手写会与契约漂移。生成页带「勿手改」标记，CI 用 --check 卡住漂移。
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]
SPEC_PATH = BACKEND_DIR / "openapi.json"
OUTPUT_DIR = BACKEND_DIR / "docs" / "api"
GENERATED_MARKER = "本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成"

#: 文档页顺序与显示名；新增 tag 时必须同步这里与 mkdocs.yml 的 nav，否则脚本报错
#: （文档顺序是产品决定，不让新 tag 悄悄排到末尾）。
TAG_PAGES: tuple[tuple[str, str, str], ...] = (
    ("服务运行", "service", "服务运行"),
    ("端点配置", "endpoints", "端点配置"),
    ("服务器目录", "filesystem", "服务器目录"),
    ("工作目录", "workdirs", "工作目录"),
    ("批次（策略实例）", "batches", "批次（策略实例）"),
    ("条目", "items", "条目"),
    ("跑批", "runs", "跑批"),
    ("评测（打分批次）", "eval", "评测（打分批次）"),
    ("导出", "export", "导出"),
    ("打标与会话", "labeling", "打标与会话"),
    ("提示词库", "prompts", "提示词库"),
    ("Skill 库", "skills", "Skill 库"),
    ("策略库", "strategies", "策略库"),
    ("tasks", "tasks", "任务"),
)

HTTP_METHODS = ("get", "post", "put", "patch", "delete", "head", "options")

#: 同一份 schema 里最常出现的默认响应描述；FastAPI 自带的英文文案在这里翻成中文。
_DEFAULT_RESPONSE_TEXT = {
    "Successful Response": "成功",
    "Validation Error": "请求参数校验失败",
    "Bad Request": "请求不合法",
    "Unauthorized": "未认证",
    "Forbidden": "无权限",
    "Not Found": "资源不存在",
    "Conflict": "状态冲突",
    "Method Not Allowed": "请求方法不支持",
    "Unprocessable Entity": "请求参数校验失败",
    "Too Many Requests": "请求过于频繁",
    "Internal Server Error": "服务器内部错误",
    "Service Unavailable": "服务暂不可用",
}

_STATUS_TEXT = {
    400: "请求不合法",
    401: "未认证",
    403: "无权限",
    404: "资源不存在",
    409: "状态冲突",
    413: "内容过大",
    422: "请求参数校验失败",
    500: "服务器内部错误",
    502: "上游服务错误",
}

type Row = tuple[str, str, bool, str]
type Operation = tuple[str, str, dict[str, Any]]


def main() -> None:
    """生成文档，或在 --check 模式下检查文档与契约是否同步。"""
    parser = argparse.ArgumentParser(description="从 openapi.json 生成接口文档")
    parser.add_argument("--check", action="store_true", help="只检查是否同步，不写文件")
    args = parser.parse_args()

    spec: dict[str, Any] = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    pages = render_pages(spec)
    if args.check:
        check_pages(pages)
    else:
        write_pages(pages)


def render_pages(spec: dict[str, Any]) -> dict[Path, str]:
    """按 tag 渲染全部页面（含总览页）。"""
    grouped = group_operations(spec)
    known = {tag for tag, _, _ in TAG_PAGES}
    unknown = sorted(set(grouped) - known)
    if unknown:
        raise SystemExit(
            "发现未登记的 tag："
            + "、".join(unknown)
            + "；请在 scripts/gen_api_docs.py 的 TAG_PAGES 中补上顺序与文件名。"
        )

    pages: dict[Path, str] = {OUTPUT_DIR / "index.md": render_overview(grouped)}
    for index, (tag, slug, display) in enumerate(TAG_PAGES, 1):
        operations = grouped.get(tag, [])
        if operations:
            pages[OUTPUT_DIR / f"{slug}.md"] = render_page(
                display, index, operations, spec
            )
    return pages


def group_operations(spec: dict[str, Any]) -> dict[str, list[Operation]]:
    """把 paths 展开成「tag → 操作列表」，保留契约里的顺序。"""
    grouped: dict[str, list[Operation]] = {}
    for path, item in spec.get("paths", {}).items():
        for method, operation in item.items():
            if method.lower() not in HTTP_METHODS or not isinstance(operation, dict):
                continue
            tags = operation.get("tags") or []
            if not tags:
                raise SystemExit(
                    f"接口 {method.upper()} {path} 没有 tag，无法归入业务域。"
                )
            grouped.setdefault(str(tags[0]), []).append(
                (method.upper(), path, operation)
            )
    return grouped


def render_overview(grouped: dict[str, list[Operation]]) -> str:
    """渲染 docs/api/index.md。"""
    blocks = [
        "# 接口文档",
        f"> {GENERATED_MARKER}，请勿手改。\n>\n"
        "> 重新生成：`cd workspace/backend && uv run python scripts/gen_api_docs.py`。",
        "接口契约的单一事实源是 `openapi.json`；前端类型、Swagger 与本目录的文档都由它派生。",
    ]
    rows = ["| 业务域 | 接口数 | 文档 |", "| --- | --- | --- |"]
    for index, (tag, slug, display) in enumerate(TAG_PAGES, 1):
        operations = grouped.get(tag, [])
        if not operations:
            continue
        rows.append(f"| {index}. {display} | {len(operations)} | [查看]({slug}.md) |")
    blocks.append("\n".join(rows))
    return "\n\n".join(blocks) + "\n"


def render_page(
    display: str,
    index: int,
    operations: list[Operation],
    spec: dict[str, Any],
) -> str:
    """渲染一个业务域页面。"""
    blocks = [
        f"# {index}. {display}",
        f"<!-- {GENERATED_MARKER}；请勿手改，接口变化后重新生成。 -->",
    ]
    for operation_index, (method, path, operation) in enumerate(operations, 1):
        blocks.extend(
            render_operation(
                operation,
                method,
                path,
                f"{index}.{operation_index}",
                spec,
            )
        )
    return "\n\n".join(blocks) + "\n"


def render_operation(
    operation: dict[str, Any],
    method: str,
    path: str,
    number: str,
    spec: dict[str, Any],
) -> list[str]:
    """渲染一个接口的三节：基本信息 / 请求参数 / 响应数据。"""
    summary = (
        operation.get("summary")
        or first_line(operation.get("description", ""))
        or f"{method} {path}"
    )
    blocks = [f"## {number} {summary}", f"### {number}.1 基本信息"]
    basics = [f"请求路径：`{path}`", f"请求方式：`{method}`"]
    description = operation.get("description", "").strip()
    if description:
        basics.append(f"接口描述：{description}")
    blocks.append("\n\n".join(basics))
    if operation.get("deprecated"):
        blocks.append("> 已废弃。")
    blocks.append(f"### {number}.2 请求参数")
    blocks.extend(render_request(operation, spec))
    blocks.append(f"### {number}.3 响应数据")
    blocks.extend(render_responses(operation, spec))
    return blocks


def render_request(operation: dict[str, Any], spec: dict[str, Any]) -> list[str]:
    """渲染路径 / 查询 / 请求头参数与请求体。"""
    blocks: list[str] = []
    parameters = operation.get("parameters") or []
    for location, label in (
        ("path", "路径参数"),
        ("query", "查询参数"),
        ("header", "请求头参数"),
        ("cookie", "Cookie 参数"),
    ):
        rows = [
            parameter_row(parameter, spec)
            for parameter in parameters
            if parameter.get("in") == location
        ]
        if rows:
            blocks.extend([f"**{label}**", render_table(rows)])

    body = operation.get("requestBody") or {}
    body = resolve_schema(body, spec)
    for content_type, content in (body.get("content") or {}).items():
        schema = content.get("schema") or {}
        blocks.append(f"**请求体格式**：`{content_type}`")
        if schema:
            rows = schema_rows(schema, spec)
            blocks.append(render_table(rows) if rows else "无可描述的结构。")
        else:
            blocks.append("无结构化请求体。")
        example = content_example(content, spec)
        if example is not None:
            blocks.extend(["**请求体样例**", json_block(example)])

    return blocks or ["无"]


def render_responses(operation: dict[str, Any], spec: dict[str, Any]) -> list[str]:
    """渲染主成功响应、示例与错误响应。"""
    responses = operation.get("responses") or {}
    status = primary_status(responses)
    if status is None:
        return ["无响应定义。"]

    response = responses[status]
    blocks = [f"响应状态：`{status}`"]
    description = response.get("description", "")
    if description and description not in {"Successful Response", "成功"}:
        blocks.append(f"说明：{description}")

    content = response.get("content") or {}
    if not content:
        blocks.append("无响应体。")
    for content_type, item in content.items():
        schema = item.get("schema") or {}
        if is_stream_operation(operation) and not schema:
            blocks.append(
                f"**响应格式**：`text/event-stream`（SSE；契约以 `{content_type}` 占位声明）"
            )
            blocks.append("流式响应（SSE），数据按事件流持续返回。")
            continue
        blocks.append(f"**响应格式**：`{content_type}`")
        if "event-stream" in content_type:
            blocks.append("流式响应（SSE），数据按事件流持续返回。")
        elif content_type.startswith("text/"):
            blocks.append("文本内容。")
        elif is_json(content_type) and schema:
            rows = schema_rows(schema, spec)
            blocks.append(render_table(rows) if rows else "无可描述的响应结构。")
        elif schema:
            blocks.append("二进制内容。")
        else:
            blocks.append("无响应体。")
        example = content_example(item, spec)
        if example is not None and (
            is_json(content_type) or "event-stream" in content_type
        ):
            blocks.extend(["**响应数据样例**", json_block(example)])

    errors = [
        f"- `{code}`：{response_text(code, item)}"
        for code, item in responses.items()
        if str(code) != str(status) and not str(code).startswith("2")
    ]
    if errors:
        blocks.extend(["**其他响应**", "\n".join(errors)])
    return blocks


def parameter_row(parameter: dict[str, Any], spec: dict[str, Any]) -> Row:
    """把 OpenAPI 参数转成表格行。"""
    schema = resolve_schema(parameter.get("schema") or {}, spec)
    note = field_note(schema, spec, str(parameter.get("description") or ""))
    return (
        str(parameter.get("name", "")),
        type_label(schema, spec),
        bool(parameter.get("required")),
        note,
    )


def schema_rows(
    schema: dict[str, Any],
    spec: dict[str, Any],
    *,
    prefix: str = "",
    depth: int = 0,
    seen: frozenset[str] = frozenset(),
    root: bool = True,
) -> list[Row]:
    """把 schema 扁平化成参数表行；嵌套字段沿用样例里的 ``|- 字段`` 写法。"""
    refs = refs_of(schema)
    if refs & seen:
        return [(prefix + "（递归）", "object", False, "递归引用，展开到此为止")]
    resolved = resolve_schema(schema, spec, seen)
    seen = seen | refs
    if not resolved:
        return []

    properties = resolved.get("properties") or {}
    if properties:
        required_names = set(resolved.get("required") or [])
        rows: list[Row] = []
        for name, property_schema in properties.items():
            rows.append(
                (
                    f"{prefix}{name}",
                    type_label(property_schema, spec),
                    name in required_names,
                    field_note(property_schema, spec),
                )
            )
            if depth < 5:
                rows.extend(
                    schema_rows(
                        property_schema,
                        spec,
                        prefix=f"{prefix}|- ",
                        depth=depth + 1,
                        seen=seen,
                        root=False,
                    )
                )
        return rows

    additional = resolved.get("additionalProperties")
    if isinstance(additional, dict):
        if not root:
            return schema_rows(
                additional,
                spec,
                prefix=prefix,
                depth=depth + 1,
                seen=seen,
                root=False,
            )
        rows = [
            (
                prefix + "（键值对）",
                type_label(additional, spec),
                True,
                field_note(additional, spec),
            )
        ]
        if depth < 5:
            rows.extend(
                schema_rows(
                    additional,
                    spec,
                    prefix=prefix + "|- ",
                    depth=depth + 1,
                    seen=seen,
                    root=False,
                )
            )
        return rows

    type_name = resolved.get("type")
    if type_name == "array" or "items" in resolved:
        item = resolved.get("items") or {}
        if not root:
            return schema_rows(
                item,
                spec,
                prefix=prefix,
                depth=depth + 1,
                seen=seen,
                root=False,
            )
        rows = [
            (
                prefix + "（元素）",
                type_label(item, spec),
                True,
                field_note(item, spec),
            )
        ]
        if depth < 5:
            rows.extend(
                schema_rows(
                    item,
                    spec,
                    prefix=prefix + "|- ",
                    depth=depth + 1,
                    seen=seen,
                    root=False,
                )
            )
        return rows

    if not root:
        return []
    return [
        (
            prefix + "（根）",
            type_label(resolved, spec),
            True,
            field_note(resolved, spec),
        )
    ]


def render_table(rows: list[Row]) -> str:
    """渲染四列表格（参数名 / 类型 / 是否必须 / 备注）。"""
    lines = [
        "| 参数名 | 类型 | 是否必须 | 备注 |",
        "| --- | --- | --- | --- |",
    ]
    for name, type_name, required, note in rows:
        lines.append(
            f"| {cell(name)} | {cell(type_name)} | "
            f"{'必须' if required else '非必须'} | {cell(note) or '—'} |"
        )
    return "\n".join(lines)


def resolve_schema(
    schema: dict[str, Any],
    spec: dict[str, Any],
    seen: frozenset[str] = frozenset(),
) -> dict[str, Any]:
    """解析 $ref / allOf / 可空联合类型，返回可直接读取的 schema。

    递归引用返回空字典；调用方用 ``refs_of`` 在展开前判环。
    """
    if not isinstance(schema, dict):
        return {}
    ref = schema.get("$ref")
    if ref:
        if ref in seen:
            return {}
        target = pointer(spec, ref)
        return resolve_schema(target, spec, seen | {ref})

    if "allOf" in schema:
        merged = {key: value for key, value in schema.items() if key != "allOf"}
        properties = dict(merged.get("properties") or {})
        required = list(merged.get("required") or [])
        for part in schema["allOf"]:
            resolved = resolve_schema(part, spec, seen)
            properties.update(resolved.get("properties") or {})
            required.extend(resolved.get("required") or [])
            for key in ("type", "items", "additionalProperties"):
                if key in resolved and key not in merged:
                    merged[key] = resolved[key]
        if properties:
            merged["properties"] = properties
        if required:
            merged["required"] = list(dict.fromkeys(required))
        return merged

    options = schema.get("anyOf") or schema.get("oneOf")
    if options:
        non_null = [option for option in options if not is_null_schema(option, spec)]
        if non_null:
            return resolve_schema(non_null[0], spec, seen)

    type_name = schema.get("type")
    if isinstance(type_name, list):
        non_null = [name for name in type_name if name != "null"]
        if non_null:
            return {**schema, "type": non_null[0]}
    return schema


def type_label(
    schema: dict[str, Any],
    spec: dict[str, Any],
    seen: frozenset[str] = frozenset(),
) -> str:
    """返回表格里显示的类型名（数组写成 ``object[]`` 这类形式）。"""
    refs = refs_of(schema)
    if refs & seen:
        return "any"
    resolved = resolve_schema(schema, spec, seen)
    if not resolved:
        return "any"
    type_name = resolved.get("type")
    if isinstance(type_name, list):
        non_null = [name for name in type_name if name != "null"]
        type_name = non_null[0] if non_null else None
    if type_name == "array" or "items" in resolved:
        return f"{type_label(resolved.get('items') or {}, spec, seen | refs)}[]"
    if type_name == "string":
        if resolved.get("format") == "binary" or resolved.get("contentMediaType"):
            return "file"
        return "string"
    if type_name in {"integer", "number", "boolean", "object"}:
        return str(type_name)
    if "properties" in resolved or "additionalProperties" in resolved:
        return "object"
    enum = resolved.get("enum")
    if enum:
        kinds = {type(value).__name__ for value in enum if value is not None}
        if kinds == {"str"}:
            return "string"
        if kinds == {"int"}:
            return "integer"
        if kinds <= {"int", "float"}:
            return "number"
        if kinds == {"bool"}:
            return "boolean"
    return "any"


def field_note(
    schema: dict[str, Any],
    spec: dict[str, Any],
    description: str = "",
) -> str:
    """汇总字段备注：说明、可空、枚举、默认值、格式。"""
    resolved = resolve_schema(schema, spec)
    notes: list[str] = []
    description = (
        description.strip() or str(resolved.get("description") or "").strip()
    ).rstrip("。；;，,")
    if description:
        notes.append(description)
    if is_nullable(schema, spec):
        notes.append("可空")
    enum = resolved.get("enum")
    if enum:
        values = ("null" if value is None else str(value) for value in enum)
        notes.append("可选值：" + "、".join(values))
    if "default" in resolved:
        notes.append(f"默认：{json.dumps(resolved['default'], ensure_ascii=False)}")
    if resolved.get("format"):
        notes.append(f"格式：{resolved['format']}")
    if isinstance(resolved.get("additionalProperties"), dict):
        notes.append("键值对")
    return "；".join(notes)


def content_example(content: dict[str, Any], spec: dict[str, Any]) -> Any | None:
    """优先用契约里的 example / examples，没有就按 schema 合成。"""
    if "example" in content:
        return content["example"]
    examples = content.get("examples")
    if isinstance(examples, dict) and examples:
        first = next(iter(examples.values()))
        if isinstance(first, dict) and "value" in first:
            return first["value"]
        return first
    schema = content.get("schema")
    if schema:
        return example_for(schema, spec)
    return None


def example_for(
    schema: dict[str, Any],
    spec: dict[str, Any],
    *,
    seen: frozenset[str] = frozenset(),
    depth: int = 0,
) -> Any:
    """按 schema 合成确定性的示例值（不猜业务语义，只保证结构真实）。"""
    refs = refs_of(schema)
    if refs & seen:
        return {}
    resolved = resolve_schema(schema, spec, seen)
    seen = seen | refs
    if not resolved or depth > 5:
        return {}
    if "example" in resolved:
        return resolved["example"]
    if "default" in resolved:
        return resolved["default"]
    if "const" in resolved:
        return resolved["const"]
    enum = resolved.get("enum")
    if enum:
        return enum[0]

    type_name = resolved.get("type")
    if isinstance(type_name, list):
        non_null = [name for name in type_name if name != "null"]
        type_name = non_null[0] if non_null else None
    if type_name == "object" or "properties" in resolved:
        properties = resolved.get("properties") or {}
        if properties:
            return {
                name: example_for(property_schema, spec, seen=seen, depth=depth + 1)
                for name, property_schema in properties.items()
            }
        additional = resolved.get("additionalProperties")
        if isinstance(additional, dict):
            return {"key": example_for(additional, spec, seen=seen, depth=depth + 1)}
        return {}
    if type_name == "array" or "items" in resolved:
        return [
            example_for(resolved.get("items") or {}, spec, seen=seen, depth=depth + 1)
        ]
    if type_name == "integer":
        return 0
    if type_name == "number":
        return 0
    if type_name == "boolean":
        return False
    if type_name == "string":
        format_name = str(resolved.get("format") or "")
        if resolved.get("contentMediaType") and not format_name:
            format_name = "binary"
        return string_example(format_name)
    return {}


def string_example(format_name: str) -> str:
    """给常见字符串格式生成稳定占位值。"""
    return {
        "date-time": "2026-01-01T00:00:00",
        "date": "2026-01-01",
        "uuid": "00000000-0000-0000-0000-000000000000",
        "uri": "https://example.com",
        "url": "https://example.com",
        "email": "user@example.com",
        "binary": "<binary>",
    }.get(format_name, "string")


def refs_of(schema: dict[str, Any]) -> frozenset[str]:
    """取出 schema 顶层的 $ref 名，用于展开时判环。"""
    ref = schema.get("$ref") if isinstance(schema, dict) else None
    return frozenset({ref}) if ref else frozenset()


def pointer(spec: dict[str, Any], ref: str) -> dict[str, Any]:
    """解析本地 JSON Pointer（如 ``#/components/schemas/X``）。"""
    if not ref.startswith("#/"):
        return {}
    current: Any = spec
    for part in ref[2:].split("/"):
        key = part.replace("~1", "/").replace("~0", "~")
        if not isinstance(current, dict) or key not in current:
            return {}
        current = current[key]
    return current if isinstance(current, dict) else {}


def is_null_schema(schema: dict[str, Any], spec: dict[str, Any]) -> bool:
    """判断 schema 是否表示 null。"""
    resolved = resolve_schema(schema, spec)
    return resolved.get("type") == "null"


def is_nullable(schema: dict[str, Any], spec: dict[str, Any]) -> bool:
    """判断 schema 是否允许 null（OpenAPI 3.1 的联合类型写法）。"""
    if not isinstance(schema, dict):
        return False
    type_name = schema.get("type")
    if isinstance(type_name, list) and "null" in type_name:
        return True
    if isinstance(schema.get("enum"), list) and None in schema["enum"]:
        return True
    for key in ("anyOf", "oneOf"):
        if any(is_null_schema(option, spec) for option in schema.get(key) or []):
            return True
    return False


def primary_status(responses: dict[str, Any]) -> str | None:
    """选主成功响应：优先 200/201/202/204，其次任意 2xx。"""
    for status in ("200", "201", "202", "204"):
        if status in responses:
            return status
    for status in responses:
        if str(status).startswith("2"):
            return str(status)
    return None


def response_text(status: str | int, response: dict[str, Any]) -> str:
    """取响应说明；FastAPI 默认英文文案翻成中文，缺失时按状态码兜底。"""
    description = str(response.get("description") or "").strip()
    if description in _DEFAULT_RESPONSE_TEXT:
        return _DEFAULT_RESPONSE_TEXT[description]
    if description:
        return description
    try:
        return _STATUS_TEXT.get(int(status), "见契约")
    except ValueError:
        return "见契约"


def is_json(content_type: str) -> bool:
    """判断内容类型是否为 JSON。"""
    return "json" in content_type.lower()


def is_stream_operation(operation: dict[str, Any]) -> bool:
    """判断接口是否为 SSE 流式接口（契约里空 schema 时靠描述识别）。"""
    description = str(operation.get("description") or "")
    return "SSE" in description or "流式" in description


def cell(value: str) -> str:
    """表格单元格转义：折叠换行，转义竖线。"""
    return " ".join(str(value).split()).replace("|", "\\|")


def json_block(value: Any) -> str:
    """渲染 JSON 代码块。"""
    return "```json\n" + json.dumps(value, ensure_ascii=False, indent=2) + "\n```"


def first_line(text: str) -> str:
    """取文本第一行非空内容。"""
    return next((line.strip() for line in text.splitlines() if line.strip()), "")


def check_pages(pages: dict[Path, str]) -> None:
    """检查生成结果与磁盘文件是否一致；不一致时以非零码退出。"""
    problems: list[str] = []
    for path, expected in pages.items():
        if not path.exists():
            problems.append(f"缺少 {path.name}")
        elif path.read_text(encoding="utf-8") != expected:
            problems.append(f"内容不同步 {path.name}")
    for path in OUTPUT_DIR.glob("*.md"):
        if path not in pages and GENERATED_MARKER in path.read_text(
            encoding="utf-8", errors="ignore"
        ):
            problems.append(f"多余 {path.name}")

    if problems:
        print("接口文档与 openapi.json 不同步：")
        for problem in problems:
            print(f"  - {problem}")
        print("请运行 uv run python scripts/gen_api_docs.py 重新生成并提交。")
        raise SystemExit(1)
    print(f"接口文档与契约同步（{len(pages)} 页）。")


def write_pages(pages: dict[Path, str]) -> None:
    """写出全部页面，并清掉不再生成的旧页面。"""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for path, content in pages.items():
        path.write_text(content, encoding="utf-8", newline="\n")
    removed: list[str] = []
    for path in OUTPUT_DIR.glob("*.md"):
        if path in pages:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if GENERATED_MARKER in text:
            path.unlink()
            removed.append(path.name)
    print(f"已生成 {len(pages)} 页接口文档：{OUTPUT_DIR}")
    if removed:
        print("已清理不再生成的页面：" + "、".join(removed))


if __name__ == "__main__":
    main()
