"""跨目录复用策略库的管理命令。

策略内嵌基础提示词正文（`prompt_body`），引用参数（`--endpoint` / `--skill`）接受各资产的
**稳定 ID 或唯一显示名**；提示词正文通过 `--prompt-body` 或 `--prompt-file` 提供。

``use`` 子命令立「当前使用策略」指针——CLI 对话域（label / chat）的缺省语境，
Web 不消费它（Web 的端点语境是策略页 chip 页内局部选择器，ADR 2026-09-30）。
"""

from dataclasses import asdict
from pathlib import Path
from typing import Annotated

import typer

from ..llm import config_id_by_display_name, has_config
from ..skills import SkillNotFoundError, get_skill, skill_id_by_display_name
from ..strategies import (
    LibraryStrategy,
    StrategyNotFoundError,
    copy_strategy,
    create_strategy,
    current_strategy_id,
    delete_strategy,
    get_strategy,
    list_strategies,
    missing_refs,
    rebind_strategy,
    set_current_strategy,
    update_strategy,
)
from .errors import handle_domain_errors
from .operations import confirm_action, print_result

app = typer.Typer(help="策略库管理", no_args_is_help=True)


def resolve_current_strategy() -> LibraryStrategy | None:
    """取「当前使用策略」条目；未设置或指针失效返回 None（消费方决定怎么报错）。

    指针失效（指向的策略已被删文件等）时顺带在 stderr 给一句提示——缺省语境挂了
    不能静默，但也不在这里直接退出：调用方可能还有全显式参数可用（外部 agent
    脚本化调用不建策略的场景），该不该硬失败由调用方按语境定。
    """
    current = current_strategy_id()
    if current is None:
        return None
    try:
        return get_strategy(current)
    except StrategyNotFoundError:
        typer.secho(
            f"提示：当前使用策略 {current} 已不存在（指针失效）；"
            "用 dsf strategy use <id> 重新设置。",
            fg=typer.colors.YELLOW,
            err=True,
        )
        return None


def _view(entry: LibraryStrategy) -> dict[str, object]:
    result = asdict(entry)
    problems = missing_refs(entry)
    result.update(available=not problems, missing_refs=problems)
    return result


def _endpoint_ref(ref: str) -> str:
    """端点引用 → 配置 ID（ID 优先，唯一显示名次之）。"""
    if has_config(ref):
        return ref
    resolved = config_id_by_display_name(ref)
    if resolved is None:
        raise typer.BadParameter(
            f"端点配置 {ref!r} 不存在（或显示名重名不唯一）；"
            "用 dsf config list 查看各配置的 ID。"
        )
    return resolved


def _skill_ref(ref: str) -> str:
    """skill 引用 → skill ID（ID 优先，唯一显示名次之）。"""
    try:
        return get_skill(ref).id
    except SkillNotFoundError:
        pass
    resolved = skill_id_by_display_name(ref)
    if resolved is None:
        raise typer.BadParameter(
            f"skill {ref!r} 不存在（或显示名重名不唯一）；用 dsf skill list 查看。"
        )
    return resolved


def _skills_argument(skills: list[str] | None, clear: bool) -> list[str] | None:
    if skills is not None and clear:
        raise typer.BadParameter("--skill 与 --clear-skills 不能同时使用。")
    return [] if clear else skills


def _read_prompt_body(prompt_body: str | None, prompt_file: Path | None) -> str | None:
    """解析 `--prompt-body` / `--prompt-file`（两者互斥）。"""
    if prompt_body is not None and prompt_file is not None:
        raise typer.BadParameter("--prompt-body 与 --prompt-file 不能同时使用。")
    if prompt_file is not None:
        try:
            return prompt_file.read_text(encoding="utf-8")
        except OSError as exc:
            raise typer.BadParameter(
                f"无法读取提示词文件 {prompt_file}：{exc.strerror or exc}"
            ) from exc
    return prompt_body


@app.command("add")
@handle_domain_errors
def add(
    name: str,
    endpoint: Annotated[str, typer.Option("--endpoint")],
    prompt_body: Annotated[
        str | None,
        typer.Option(
            "--prompt-body", help="内嵌基础提示词正文（与 --prompt-file 互斥）"
        ),
    ] = None,
    prompt_file: Annotated[
        Path | None,
        typer.Option("--prompt-file", help="从文本文件读取基础提示词正文"),
    ] = None,
    skills: Annotated[list[str] | None, typer.Option("--skill")] = None,
    description: Annotated[str, typer.Option("--desc")] = "",
) -> None:
    """保存一份策略，引用的端点和 Skill 须已存在（参数 = ID 或唯一显示名）。"""
    resolved_prompt = _read_prompt_body(prompt_body, prompt_file)
    print_result(
        _view(
            create_strategy(
                name=name,
                endpoint_id=_endpoint_ref(endpoint),
                prompt_body="" if resolved_prompt is None else resolved_prompt,
                skill_ids=[_skill_ref(skill) for skill in (skills or [])],
                description=description,
            )
        )
    )


@app.command("list")
@handle_domain_errors
def list_all() -> None:
    """列出策略和实时引用健康度，失效策略仍可见。"""
    print_result([_view(entry) for entry in list_strategies()])


@app.command("show")
@handle_domain_errors
def show(strategy_id: str) -> None:
    """按稳定 ID 查看策略。"""
    print_result(_view(get_strategy(strategy_id)))


@app.command("use")
@handle_domain_errors
def use(
    strategy_id: Annotated[
        str | None,
        typer.Argument(help="要设为当前使用的库策略 id；省略时查看当前指向"),
    ] = None,
) -> None:
    """查看或设置「当前使用策略」——dsf label / dsf chat 缺省时的组合来源。"""
    if strategy_id is None:
        current = current_strategy_id()
        if current is None:
            typer.echo("（当前没有使用中的策略——dsf strategy use <id> 设置）")
            return
        entry = get_strategy(current)
        typer.echo(f"当前使用：{entry.name} ({entry.id})")
        return
    entry = set_current_strategy(strategy_id)
    typer.secho(f"已设为当前使用：{entry.name} ({entry.id})", fg=typer.colors.GREEN)


@app.command("edit")
@handle_domain_errors
def edit(
    strategy_id: str,
    name: Annotated[str | None, typer.Option("--name")] = None,
    endpoint: Annotated[str | None, typer.Option("--endpoint")] = None,
    prompt_body: Annotated[
        str | None,
        typer.Option(
            "--prompt-body", help="更新内嵌基础提示词正文（与 --prompt-file 互斥）"
        ),
    ] = None,
    prompt_file: Annotated[
        Path | None,
        typer.Option("--prompt-file", help="从文本文件更新基础提示词正文"),
    ] = None,
    skills: Annotated[list[str] | None, typer.Option("--skill")] = None,
    clear_skills: Annotated[bool, typer.Option("--clear-skills")] = False,
    description: Annotated[str | None, typer.Option("--desc")] = None,
) -> None:
    """只修改明确提供的字段，已有批次快照保持不变。"""
    selected_skills = _skills_argument(skills, clear_skills)
    resolved_prompt = _read_prompt_body(prompt_body, prompt_file)
    if all(
        value is None
        for value in (name, endpoint, resolved_prompt, selected_skills, description)
    ):
        raise typer.BadParameter("请至少提供一个要修改的字段。")
    current = get_strategy(strategy_id)
    print_result(
        _view(
            update_strategy(
                strategy_id,
                name=current.name if name is None else name,
                endpoint_id=(
                    current.endpoint_id if endpoint is None else _endpoint_ref(endpoint)
                ),
                prompt_body=(
                    current.prompt_body if resolved_prompt is None else resolved_prompt
                ),
                skill_ids=(
                    current.skill_ids
                    if selected_skills is None
                    else [_skill_ref(skill) for skill in selected_skills]
                ),
                description=current.description if description is None else description,
            )
        )
    )


@app.command("copy")
@handle_domain_errors
def copy(strategy_id: str) -> None:
    """复制一份策略，分配新 ID，保留原组合。"""
    print_result(_view(copy_strategy(strategy_id)))


@app.command("rm")
@handle_domain_errors
def remove(
    strategy_id: str,
    yes: Annotated[bool, typer.Option("--yes")] = False,
) -> None:
    """删除库策略，已经应用的批次仍可使用快照。"""
    entry = get_strategy(strategy_id)
    confirm_action(f"删除库策略「{entry.name}」？已应用批次保持不变。", yes)
    delete_strategy(strategy_id)
    print_result({"deleted": strategy_id})


@app.command("rebind")
@handle_domain_errors
def rebind(
    strategy_id: str,
    endpoint: Annotated[str | None, typer.Option("--endpoint")] = None,
    skills: Annotated[list[str] | None, typer.Option("--skill")] = None,
    clear_skills: Annotated[bool, typer.Option("--clear-skills")] = False,
) -> None:
    """重新指定缺失引用，未指定的引用保持原样。"""
    selected_skills = _skills_argument(skills, clear_skills)
    if endpoint is None and selected_skills is None:
        raise typer.BadParameter("请提供要重新指定的引用。")
    print_result(
        _view(
            rebind_strategy(
                strategy_id,
                endpoint_id=None if endpoint is None else _endpoint_ref(endpoint),
                skill_ids=(
                    None
                    if selected_skills is None
                    else [_skill_ref(skill) for skill in selected_skills]
                ),
            )
        )
    )
