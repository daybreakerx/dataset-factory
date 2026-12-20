"""打标与会话端点：POST /api/label、POST /api/label/stream、POST /api/label/summarize-rule、GET /api/sessions/{latest,id}。"""

from __future__ import annotations

import base64
import binascii
import json
from collections.abc import Generator
from pathlib import Path

from fastapi import APIRouter, Response
from fastapi.responses import FileResponse, StreamingResponse

from ..labeling import (
    LabelingEngine,
    SessionSnapshot,
    StreamFinished,
    StreamStarted,
    active_session_ids,
)
from ..llm import (
    VIDEO_MIME_BY_SUFFIX,
    LLMError,
    StreamDelta,
    build_completer,
    read_config,
)
from ..sessions import (
    SessionError,
    SessionNotFoundError,
    attachment_path,
    delete_session,
    latest_session_id,
    latest_session_id_for,
    retain_latest_for,
    write_strategy_id,
)
from ..strategies import LibraryStrategy, StrategyNotFoundError, get_strategy
from ..workdir.assets import mime_for_suffix
from .problems import ProblemError, problem
from .schemas import (
    AssignStrategyRequest,
    HistoryMessageView,
    LabelRequest,
    LabelResponse,
    SessionSnapshotResponse,
    SettingsView,
    SummarizeRuleRequest,
    SummarizeRuleResponse,
)

router = APIRouter(prefix="/api", tags=["打标与会话"])

_VIDEO_MIME = VIDEO_MIME_BY_SUFFIX
_DRAFT_BUCKET = "__new__"


def build_engine(endpoint_id: str) -> LabelingEngine:
    """按端点配置 ID 装配打标引擎（api 版工厂，测试 monkeypatch 注入假客户端）。"""
    config = read_config(endpoint_id)
    return LabelingEngine(build_completer(config), config.model)


def _lookup_strategy(
    strategy_id: str | None, *, required: bool = False
) -> LibraryStrategy | None:
    """当 strategy_id 指向真实库策略时读出条目；草稿桶（__new__）或空值返回 None。"""
    if not strategy_id or strategy_id == _DRAFT_BUCKET:
        return None
    try:
        return get_strategy(strategy_id)
    except StrategyNotFoundError:
        if required:
            raise
        return None


def _resolve_turn_params(
    request: LabelRequest,
) -> tuple[str, str | None, list[str] | None]:
    """解析本轮试标的 (endpoint_id, prompt_body, skill_ids)。

    优先级：请求显式传入 > strategy_id 对应库策略的默认配置 > 会话已有设置（续接）。
    endpoint_id 作为临时覆盖时不会修改策略本身，只传给本轮引擎并记入会话设置。
    """
    strategy = _lookup_strategy(
        request.strategy_id, required=request.endpoint_id is None
    )
    endpoint_id = request.endpoint_id or (
        strategy.endpoint_id if strategy is not None and strategy.endpoint_id else None
    )
    if not endpoint_id:
        raise ProblemError(
            400,
            "endpoint-not-selected",
            "未指定模型端点",
            "请提供 endpoint_id，或为所选策略绑定默认模型端点后再试标。",
        )
    prompt_body = request.prompt_body
    if prompt_body is None and strategy is not None and request.session_id is None:
        prompt_body = strategy.prompt_body
    skill_ids = request.skill_ids
    if skill_ids is None and strategy is not None and request.session_id is None:
        skill_ids = list(strategy.skill_ids)
    return endpoint_id, prompt_body, skill_ids


def _decode_media(payload: str, kind: str) -> bytes:
    """把 data URL 或纯 base64 解码成媒体字节；不合法即 400（输入翻译在入口层做）。"""
    raw = payload.split(",", 1)[-1] if payload.startswith("data:") else payload
    try:
        return base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ProblemError(
            400,
            "media-base64-invalid",
            "媒体内容不合法",
            f"{kind} base64 内容不合法；请确认上传的是有效文件。",
        ) from exc


@router.post(
    "/label",
    response_model=LabelResponse,
    responses={
        400: problem(
            "输入不合法（图片 / 视频不合法或互斥、提示词未提供、空轮、端点配置缺失）"
        ),
        404: problem("会话 / 策略 / 端点配置不存在"),
        502: problem("模型端点调用失败"),
        500: problem("会话落盘等内部错误"),
    },
)
def label(request: LabelRequest) -> LabelResponse:
    """跑一轮打标（支持按 strategy_id 继承默认配置，并允许临时覆盖 endpoint_id）。"""
    if request.image_base64 and request.video_base64:
        raise ProblemError(
            400,
            "media-exclusive",
            "图片与视频互斥",
            "图片与视频只能带一个（一期单素材/次）。",
        )
    endpoint_id, prompt_body, skill_ids = _resolve_turn_params(request)
    image_bytes = (
        _decode_media(request.image_base64, "图片") if request.image_base64 else None
    )
    video_bytes = (
        _decode_media(request.video_base64, "视频") if request.video_base64 else None
    )
    video_mime = _VIDEO_MIME.get(Path(request.video_name).suffix.lower(), "video/mp4")
    result = build_engine(endpoint_id).label(
        session_id=request.session_id,
        prompt_body=prompt_body,
        skill_ids=skill_ids,
        endpoint_id=endpoint_id,
        instruction=request.instruction,
        image_bytes=image_bytes,
        image_name=request.image_name,
        video_bytes=video_bytes,
        video_name=request.video_name,
        video_mime=video_mime,
        video_fps=int(request.video_fps),
        video_max_frames=request.video_max_frames,
        strategy_id=request.strategy_id,
    )
    _retain_bucket(request.strategy_id, keep=result.session_id)
    return LabelResponse(
        session_id=result.session_id,
        caption=result.caption,
        model=result.model,
    )


@router.post(
    "/label/stream",
    responses={
        400: problem(
            "输入不合法（同 /api/label；预备段失败走正常状态码，流中失败发 error 事件）"
        ),
        404: problem("会话 / 策略 / 端点配置不存在"),
    },
)
def label_stream(request: LabelRequest) -> StreamingResponse:
    """流式打标（SSE）：事件 = start → delta(kind=reasoning|content)… → done；失败发 error。"""
    if request.image_base64 and request.video_base64:
        raise ProblemError(
            400,
            "media-exclusive",
            "图片与视频互斥",
            "图片与视频只能带一个（一期单素材/次）。",
        )
    endpoint_id, prompt_body, skill_ids = _resolve_turn_params(request)
    image_bytes = (
        _decode_media(request.image_base64, "图片") if request.image_base64 else None
    )
    video_bytes = (
        _decode_media(request.video_base64, "视频") if request.video_base64 else None
    )
    video_mime = _VIDEO_MIME.get(Path(request.video_name).suffix.lower(), "video/mp4")
    generator = build_engine(endpoint_id).label_stream(
        session_id=request.session_id,
        prompt_body=prompt_body,
        skill_ids=skill_ids,
        endpoint_id=endpoint_id,
        instruction=request.instruction,
        image_bytes=image_bytes,
        image_name=request.image_name,
        video_bytes=video_bytes,
        video_name=request.video_name,
        video_mime=video_mime,
        video_fps=int(request.video_fps),
        video_max_frames=request.video_max_frames,
        strategy_id=request.strategy_id,
    )
    first = next(generator)

    def event_stream() -> Generator[str, None, None]:
        try:
            yield _sse_event(first)
            for item in generator:
                yield _sse_event(item)
                if isinstance(item, StreamFinished):
                    _retain_bucket(request.strategy_id, keep=item.result.session_id)
        except LLMError as exc:
            yield _sse("error", {"message": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post(
    "/label/summarize-rule",
    response_model=SummarizeRuleResponse,
    responses={
        400: problem("修改要求为空或未指定模型端点"),
        404: problem("策略 / 会话 / 端点配置不存在"),
        502: problem("模型端点调用失败"),
    },
)
def summarize_rule(request: SummarizeRuleRequest) -> SummarizeRuleResponse:
    """将试标对话中的用户修改要求提炼为一条简洁规则，供追加到策略提示词正文。"""
    strategy: LibraryStrategy | None = None
    if request.strategy_id and request.strategy_id != _DRAFT_BUCKET:
        strategy = get_strategy(request.strategy_id)
    endpoint_id = request.endpoint_id or (
        strategy.endpoint_id if strategy is not None and strategy.endpoint_id else None
    )
    if not endpoint_id:
        raise ProblemError(
            400,
            "endpoint-not-selected",
            "未指定模型端点",
            "请提供 endpoint_id 或绑定了默认端点的 strategy_id 以执行规则总结。",
        )
    current_prompt = request.current_prompt or (
        strategy.prompt_body if strategy is not None else ""
    )
    context_messages: list[tuple[str, str]] = []
    if request.session_id:
        snap = LabelingEngine.restore(request.session_id)
        context_messages = [(m.role, m.text) for m in snap.messages[-4:]]
    engine = build_engine(endpoint_id)
    rule = engine.summarize_rule(
        request.instruction,
        current_prompt=current_prompt,
        context_messages=context_messages,
    )
    return SummarizeRuleResponse(rule=rule, model=engine.model)


def _sse_event(
    item: StreamStarted | StreamDelta | StreamFinished,
) -> str:
    """把引擎的流事件转成一条 SSE 帧。"""
    if isinstance(item, StreamStarted):
        return _sse("start", {"session_id": item.session_id})
    if isinstance(item, StreamDelta):
        return _sse("delta", {"kind": item.kind, "text": item.text})
    payload: dict[str, str] = {
        "session_id": item.result.session_id,
        "caption": item.result.caption,
    }
    if item.result.model:
        payload["model"] = item.result.model
    return _sse("done", payload)


def _sse(event: str, data: dict[str, str]) -> str:
    """一条 SSE 帧（event + data 两行）；JSON 不转义中文，保持可读。"""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.get(
    "/sessions/latest",
    response_model=SessionSnapshotResponse,
    responses={404: problem("还没有任何会话")},
)
def latest_session(strategy_id: str | None = None) -> SessionSnapshotResponse:
    """最新会话快照（重启恢复入口）；一个会话都没有时 404。"""
    session_id = (
        latest_session_id_for(strategy_id, source="web")
        if strategy_id
        else latest_session_id(source="web")
    )
    if session_id is None:
        raise ProblemError(
            404,
            "no-sessions",
            "还没有任何会话",
            "还没有任何会话；发第一轮打标即自动创建。",
        )
    return _snapshot_response(LabelingEngine.restore(session_id))


@router.get(
    "/sessions/{session_id}",
    response_model=SessionSnapshotResponse,
    responses={404: problem("会话不存在")},
)
def get_session(session_id: str) -> SessionSnapshotResponse:
    """某会话快照（设置 + 对话历史 + 归属）。"""
    return _snapshot_response(LabelingEngine.restore(session_id))


def _retain_bucket(strategy_id: str | None, *, keep: str) -> None:
    """按桶滚动保留：桶内只留 ``keep``，其余 web 来源会话删除。"""
    if strategy_id:
        retain_latest_for(strategy_id, keep=keep, source="web")


@router.post(
    "/sessions/{session_id}/strategy",
    response_model=SessionSnapshotResponse,
    responses={
        404: problem("会话不存在"),
        400: problem("strategy_id 非法"),
    },
)
def assign_session_strategy(
    session_id: str, body: AssignStrategyRequest
) -> SessionSnapshotResponse:
    """改挂会话归属：保存新策略时把当前草稿会话从 ``__new__`` 挂到新 id。"""
    try:
        write_strategy_id(session_id, body.strategy_id)
    except SessionNotFoundError as exc:
        raise ProblemError(404, "session-not-found", "会话不存在", str(exc)) from exc
    except SessionError as exc:
        raise ProblemError(
            400, "session-strategy-write-failed", "会话归属改写失败", str(exc)
        ) from exc
    return _snapshot_response(LabelingEngine.restore(session_id))


@router.delete(
    "/sessions/{session_id}",
    status_code=204,
    responses={
        404: problem("会话不存在"),
        409: problem("会话有进行中的打标轮次"),
    },
)
def delete_session_endpoint(session_id: str) -> Response:
    """删除一个会话（事件流 + 附件 + 归属；有轮次在写时拒绝）。"""
    if session_id in active_session_ids():
        raise ProblemError(
            409,
            "session-busy",
            "会话正在打标",
            "该会话正在打标，请等本轮结束或停止后再删除。",
        )
    try:
        delete_session(session_id)
    except SessionNotFoundError as exc:
        raise ProblemError(404, "session-not-found", "会话不存在", str(exc)) from exc
    except SessionError as exc:
        raise ProblemError(
            409, "session-delete-failed", "会话删除失败", str(exc)
        ) from exc
    return Response(status_code=204)


def _snapshot_response(snapshot: SessionSnapshot) -> SessionSnapshotResponse:
    """把引擎的 SessionSnapshot 翻译成响应模型（入口层只做翻译）。"""
    return SessionSnapshotResponse(
        session_id=snapshot.session_id,
        strategy_id=snapshot.strategy_id,
        settings=SettingsView(
            prompt_body=snapshot.settings.prompt_body,
            skill_ids=list(snapshot.settings.skill_ids),
            endpoint_id=snapshot.settings.endpoint_id,
        ),
        messages=[
            HistoryMessageView(
                role=item.role,
                text=item.text,
                attachment=item.attachment,
                reasoning=item.reasoning,
                partial=item.partial,
                elapsed_ms=item.elapsed_ms,
                reasoning_ms=item.reasoning_ms,
                partial_reason=item.partial_reason,
                ts=item.ts,
                model=item.model,
            )
            for item in snapshot.messages
        ],
    )


@router.get(
    "/sessions/{session_id}/attachments/{name}",
    response_class=FileResponse,
    responses={
        404: problem("会话或附件不存在"),
        400: problem("附件名非法"),
    },
)
def session_attachment(session_id: str, name: str) -> FileResponse:
    """取会话附件的文件字节。"""
    return FileResponse(
        attachment_path(session_id, name),
        filename=name,
        content_disposition_type="inline",
        media_type=mime_for_suffix(Path(name).suffix),
    )
