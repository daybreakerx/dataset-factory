"""打标命令：``dsf label``（单发 + 会话续接，供外部 agent）与 ``dsf chat``（终端多轮）。

两个命令走同一打标核心（LabelingEngine），与 Web 端能力对等；``dsf label`` 首次调用返回
会话 id，之后带 ``--session`` 续接即带历史的迭代改写。端点语境（ADR 2026-09-30
「全局当前使用退役」）：缺省用「当前使用策略」（``dsf strategy use`` 设置）的完整组合
（端点 + 内嵌基础提示词 + 启用 Skill），``--endpoint`` / ``--prompt-body`` / ``--prompt-file`` /
``-s`` 显式给出时单次覆盖（不写回策略——组合的持久变更走 strategy edit / rebind）；
``--endpoint`` 每轮都显式解析（与 Web 逐轮携带对等）。
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Annotated

import typer

from ..labeling import LabelingEngine
from ..llm import (
    VIDEO_EXTENSIONS,
    VIDEO_MIME_BY_SUFFIX,
    LLMError,
    build_completer,
    config_id_by_display_name,
    has_config,
    read_config,
)
from ..sessions import SessionError, latest_session_id_for
from ..skills import SkillNotFoundError, get_skill, skill_id_by_display_name
from ..strategies import LibraryStrategy
from .errors import DOMAIN_ERRORS, handle_domain_errors
from .strategy import resolve_current_strategy

# chat 输入行里附件的轻量语法：`@文件路径 指令`（@ 开头第一个词是附件路径，其余是指令；
# 图片 / 视频按扩展名区分，视频扩展名集合以 llm 层的 VIDEO_EXTENSIONS 为准）。
_AT_SYNTAX = re.compile(r"^@(\S+)\s*(.*)$")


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


def _skill_ref(ref: str) -> str:
    """--skill 的引用（ID 或唯一显示名）→ skill ID（解析不到退出码 1）。"""
    try:
        return get_skill(ref).id
    except SkillNotFoundError:
        pass
    resolved = skill_id_by_display_name(ref)
    if resolved is None:
        typer.secho(
            f"错误：skill {ref!r} 不存在（或显示名重名不唯一）；"
            "用 dsf skill list 查看 ID 与已导入清单。",
            fg=typer.colors.RED,
            err=True,
        )
        raise typer.Exit(1)
    return resolved


def _endpoint_ref(ref: str) -> str:
    """--endpoint 的引用（ID 或唯一显示名）→ 配置 ID（解析不到按用法错误退出）。"""
    if has_config(ref):
        return ref
    resolved = config_id_by_display_name(ref)
    if resolved is None:
        raise typer.BadParameter(
            f"端点配置 {ref!r} 不存在（或显示名重名不唯一）；"
            "用 dsf config list 查看各配置的 ID。"
        )
    return resolved


def _endpoint_for(endpoint_ref: str | None, strategy: LibraryStrategy | None) -> str:
    """本轮端点的解析结果：显式 --endpoint 优先（单次覆盖），否则取当前策略的端点。

    Raises:
        typer.Exit: 未显式指定且没有当前使用策略（缺省语境整体不可用），给出可操作提示。
    """
    if endpoint_ref is not None:
        return _endpoint_ref(endpoint_ref)
    if strategy is not None:
        return strategy.endpoint_id
    typer.secho(
        "错误：未设置当前使用策略，且未显式指定 --endpoint；"
        "用 dsf strategy use <id> 设置，或本轮显式给出 --endpoint。",
        fg=typer.colors.RED,
        err=True,
    )
    raise typer.Exit(1)


def build_engine(endpoint_id: str) -> LabelingEngine:
    """从已解析的端点配置 id 装配打标引擎（缺省语境的解析在命令体完成）。

    独立成函数是给测试留注入位：monkeypatch 本函数返回带假客户端的引擎，即可离线测
    CLI 全流程（llm 层可被 mock）；把解析留在命令体也是为了测试——报错分支不被
    引擎注入位屏蔽。
    """
    config = read_config(endpoint_id)
    return LabelingEngine(build_completer(config), config.model, source="cli")


@handle_domain_errors
def label(
    endpoint_ref: Annotated[
        str | None,
        typer.Option(
            "--endpoint",
            help="端点配置（ID 或唯一显示名）；缺省用当前使用策略的端点，显式给出即单次覆盖",
        ),
    ] = None,
    message: Annotated[
        str,
        typer.Option(
            "--message", "-m", help="打标指令（纯图轮可省，任务说明在基础提示词里）"
        ),
    ] = "",
    prompt_body: Annotated[
        str | None,
        typer.Option(
            "--prompt-body",
            "-p",
            help="基础提示词正文；缺省取当前策略，续接沿用会话设置",
        ),
    ] = None,
    prompt_file: Annotated[
        Path | None,
        typer.Option(
            "--prompt-file",
            help="从文件读取基础提示词正文（与 --prompt-body 互斥）",
        ),
    ] = None,
    skill_refs: Annotated[
        list[str] | None,
        typer.Option(
            "--skill",
            "-s",
            help="启用的 skill（ID 或唯一显示名，可多次）；缺省取当前策略，续接沿用会话",
        ),
    ] = None,
    image: Annotated[
        Path | None, typer.Option("--image", "-i", help="图片文件路径")
    ] = None,
    video: Annotated[
        Path | None,
        typer.Option("--video", "-v", help="视频文件路径（与 --image 互斥）"),
    ] = None,
    video_fps: Annotated[
        int,
        typer.Option(
            "--video-fps",
            min=1,
            max=10,
            help="视频抽帧 fps（整型 1–10，默认 2）",
        ),
    ] = 2,
    video_max_frames: Annotated[
        int,
        typer.Option("--video-max-frames", help="视频抽帧帧数上限（默认 16）"),
    ] = 16,
    session_id: Annotated[
        str | None, typer.Option("--session", help="续接的会话 id；缺省新建会话")
    ] = None,
    as_json: Annotated[
        bool,
        typer.Option(
            "--json", help="按 JSON 输出（会话 id + caption），供外部 agent 解析"
        ),
    ] = False,
) -> None:
    """单发打标：发图片或视频 + 指令，输出 caption；带 --session 续接即迭代改写。"""
    if image is not None and video is not None:
        raise typer.BadParameter("图片与视频只能带一个（--image 与 --video 互斥）。")
    explicit_prompt = _read_prompt_body(prompt_body, prompt_file)
    strategy = resolve_current_strategy()
    resolved_endpoint = _endpoint_for(endpoint_ref, strategy)
    engine = build_engine(resolved_endpoint)
    video_bytes = video.read_bytes() if video is not None else None
    video_mime = (
        VIDEO_MIME_BY_SUFFIX.get(video.suffix.lower(), "video/mp4")
        if video is not None
        else "video/mp4"
    )
    default_prompt = (
        strategy.prompt_body
        if strategy is not None and session_id is None and explicit_prompt is None
        else None
    )
    default_skills = (
        strategy.skill_ids
        if strategy is not None and session_id is None and skill_refs is None
        else None
    )
    result = engine.label(
        session_id=session_id,
        prompt_body=explicit_prompt if explicit_prompt is not None else default_prompt,
        skill_ids=[_skill_ref(item) for item in (skill_refs or [])]
        if skill_refs
        else default_skills,
        instruction=message,
        image=image,
        video_bytes=video_bytes,
        video_name=video.name if video is not None else "video.mp4",
        video_mime=video_mime,
        video_fps=video_fps,
        video_max_frames=video_max_frames,
        strategy_id=strategy.id if strategy is not None else None,
        endpoint_id=resolved_endpoint,
    )
    if as_json:
        typer.echo(
            json.dumps(
                {
                    "session_id": result.session_id,
                    "caption": result.caption,
                    "model": result.model,
                },
                ensure_ascii=False,
            )
        )
    else:
        typer.echo(result.caption)
        typer.secho(
            f"会话: {result.session_id}（迭代改写用 --session {result.session_id} 续接）",
            fg=typer.colors.YELLOW,
            err=True,
        )


@handle_domain_errors
def chat(
    endpoint_ref: Annotated[
        str | None,
        typer.Option(
            "--endpoint",
            help="端点配置（ID 或唯一显示名）；缺省用当前使用策略的端点，显式给出即单次覆盖",
        ),
    ] = None,
    prompt_body: Annotated[
        str | None,
        typer.Option(
            "--prompt-body",
            "-p",
            help="基础提示词正文；缺省取当前策略，恢复沿用会话设置",
        ),
    ] = None,
    prompt_file: Annotated[
        Path | None,
        typer.Option(
            "--prompt-file",
            help="从文件读取基础提示词正文（与 --prompt-body 互斥）",
        ),
    ] = None,
    skill_refs: Annotated[
        list[str] | None,
        typer.Option(
            "--skill",
            "-s",
            help="启用的 skill（ID 或唯一显示名，可多次）；缺省取当前策略，恢复沿用会话",
        ),
    ] = None,
    video_fps: Annotated[
        int,
        typer.Option(
            "--video-fps",
            min=1,
            max=10,
            help="@ 附带视频的抽帧 fps（整型 1–10，默认 2）",
        ),
    ] = 2,
    video_max_frames: Annotated[
        int,
        typer.Option("--video-max-frames", help="@ 附带视频的抽帧帧数上限（默认 16）"),
    ] = 16,
    session_id: Annotated[
        str | None,
        typer.Option(
            "--session",
            help="要恢复的会话 id；缺省恢复当前策略最近一次 CLI 会话（无则新建）",
        ),
    ] = None,
) -> None:
    """终端多轮打标：交互输入指令（附图 / 附视频用 `@文件路径 指令`），Ctrl+D / Ctrl+C 退出。"""
    explicit_prompt = _read_prompt_body(prompt_body, prompt_file)
    strategy = resolve_current_strategy()
    resolved_endpoint = _endpoint_for(endpoint_ref, strategy)
    engine = build_engine(resolved_endpoint)
    chapter = strategy.id if strategy is not None else None
    if session_id is None:
        session_id = (
            latest_session_id_for(strategy.id, source="cli") if strategy else None
        )
    if session_id is not None:
        snapshot = engine.restore(session_id)
        typer.secho(
            f"— 恢复会话 {session_id}（{len(snapshot.messages)} 条历史）—",
            fg=typer.colors.YELLOW,
        )
        for item in snapshot.messages[-6:]:
            _print_history_line(item.role, item.text, item.attachment)
        raw_prompt = (snapshot.settings.prompt_body or "").strip()
        preview = raw_prompt.splitlines()[0][:60] if raw_prompt else "（空）"
        typer.secho(
            f"当前基础提示词: {preview}",
            fg=typer.colors.YELLOW,
        )
    typer.echo("输入指令开始（附图 / 附视频：@文件路径 指令；退出：Ctrl+D / Ctrl+C）")
    while True:
        try:
            line = input("\n> ")
        except (EOFError, KeyboardInterrupt):
            typer.echo()
            break
        attachment, instruction = _parse_chat_line(line)
        if not instruction and attachment is None and not line.strip():
            continue
        default_prompt = (
            strategy.prompt_body
            if strategy is not None and session_id is None and explicit_prompt is None
            else None
        )
        default_skills = (
            strategy.skill_ids
            if strategy is not None and session_id is None and skill_refs is None
            else None
        )
        try:
            if attachment is not None and attachment.suffix.lower() in VIDEO_EXTENSIONS:
                result = engine.label(
                    session_id=session_id,
                    prompt_body=(
                        explicit_prompt
                        if explicit_prompt is not None
                        else default_prompt
                    ),
                    skill_ids=[_skill_ref(item) for item in (skill_refs or [])]
                    if skill_refs
                    else default_skills,
                    instruction=instruction,
                    video_bytes=_read_chat_video(attachment),
                    video_name=attachment.name,
                    video_mime=VIDEO_MIME_BY_SUFFIX.get(
                        attachment.suffix.lower(), "video/mp4"
                    ),
                    video_fps=video_fps,
                    video_max_frames=video_max_frames,
                    strategy_id=chapter,
                    endpoint_id=resolved_endpoint,
                )
            else:
                result = engine.label(
                    session_id=session_id,
                    prompt_body=(
                        explicit_prompt
                        if explicit_prompt is not None
                        else default_prompt
                    ),
                    skill_ids=[_skill_ref(item) for item in (skill_refs or [])]
                    if skill_refs
                    else default_skills,
                    instruction=instruction,
                    image=attachment,
                    strategy_id=chapter,
                    endpoint_id=resolved_endpoint,
                )
        except DOMAIN_ERRORS as exc:
            _report_turn_failure(exc)
            continue
        session_id = result.session_id
        explicit_prompt = None  # 首轮落定后由会话设置携带，不再重复传
        skill_refs = None
        typer.echo(result.caption)


def _report_turn_failure(exc: BaseException) -> None:
    """逐轮容错的统一报错：本轮失败打印可操作消息后由调用方继续下一轮（历史已在盘上）。"""
    typer.secho(f"错误：{exc}", fg=typer.colors.RED, err=True)
    if isinstance(exc, LLMError) and exc.retryable:
        typer.secho(
            "该错误通常是暂时性的（网络 / 超时），可直接重发本轮。",
            fg=typer.colors.YELLOW,
            err=True,
        )


def _parse_chat_line(line: str) -> tuple[Path | None, str]:
    """解析 chat 输入行：`@文件路径 指令` → (附件路径, 指令)；普通行 → (None, 原文)。"""
    matched = _AT_SYNTAX.match(line.strip())
    if matched is None:
        return None, line
    return Path(matched.group(1)), matched.group(2)


def _read_chat_video(attachment: Path) -> bytes:
    """读 @ 附带的视频文件字节（视频扩展名判定以 llm 层 VIDEO_EXTENSIONS 为准）。"""
    try:
        return attachment.read_bytes()
    except OSError as exc:
        raise SessionError(
            f"无法读取视频 {attachment}（{exc.strerror or exc}）；请检查路径后重发本轮。"
        ) from exc


def _print_history_line(role: str, text: str, attachment: str | None) -> None:
    """打印一条历史消息（角色前缀 + 附件标注，终端回放用）。"""
    attachment_note = f"  [@{attachment}]" if attachment else ""
    typer.secho(f"{role}: {text}{attachment_note}", fg=typer.colors.CYAN)
