"""api 入口层的请求 / 响应模型（pydantic）——HTTP 边界的运行时校验。

字段类型错 → FastAPI 自动 422（一次报全部校验错误）；业务规则（提示词
不存在、图片非法等）由核心库的域异常给出、错误映射表翻译成 HTTP 状态码。
"""

from __future__ import annotations

from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    model_validator,
)

from ..llm import SUPPORTED_API_FORMAT
from ..runs import RunMode


class LabelRequest(BaseModel):
    """POST /api/label 与 POST /api/label/stream 的请求体。"""

    endpoint_id: str | None = Field(
        default=None,
        description=(
            "本轮临时覆盖的端点配置 ID（不改策略配置）；缺省时从 strategy_id 对应策略读取"
        ),
    )
    session_id: str | None = Field(default=None, description="续接的会话 id；缺省新建")
    prompt_body: str | None = Field(
        default=None,
        description="实时提示词正文；缺省时优先从 strategy_id 读取，续接时沿用会话设置",
    )
    skill_ids: list[str] | None = Field(
        default=None, description="启用的 skill ID 清单；缺省沿用策略或会话设置"
    )
    instruction: str = Field(default="", description="打标指令（纯图轮可空）")
    image_base64: str | None = Field(
        default=None, description="图片（data URL 或纯 base64）；缺省纯文本轮"
    )
    image_name: str = Field(default="image.png", description="图片原始文件名")
    video_base64: str | None = Field(
        default=None,
        description="视频（data URL 或纯 base64）；与图片互斥（一期单素材/次）",
    )
    video_name: str = Field(default="video.mp4", description="视频原始文件名")
    video_fps: float = Field(
        default=2.0,
        ge=0.1,
        le=10.0,
        description="视频抽帧 fps（整数值，1–10；端点对浮点 fps 判非法，整性在模型校验器兜底）",
    )
    video_max_frames: int = Field(
        default=16, ge=1, le=256, description="视频抽帧帧数上限"
    )
    strategy_id: str | None = Field(
        default=None,
        description=(
            "会话归属（策略 id 或 __new__ 草稿桶）：新建会话时盖章，续接时忽略"
            "（归属跟随既有会话）"
        ),
    )

    @model_validator(mode="after")
    def _video_fps_is_integral(self) -> LabelRequest:
        """视频轮的 fps 必须是整数值：端点（SiliconFlow）对浮点 fps 判 20015 非法。

        契约类型保持 number（避免破坏性变更挡板），整性收窄在边界校验器兜底；
        非整数值 → 422，错误消息给到可操作的原因。
        """
        if self.video_base64 is not None and self.video_fps != int(self.video_fps):
            raise ValueError(
                "video_fps 必须为整数值（如 1、2、4）：打标端点对浮点 fps 判参数非法。"
            )
        return self


class LabelResponse(BaseModel):
    """POST /api/label 的响应体。"""

    session_id: str
    caption: str
    model: str | None = Field(default=None, description="本轮实际调用的模型名")


class SummarizeRuleRequest(BaseModel):
    """POST /api/label/summarize-rule 的请求体：将对话修改指令提炼为单条规则。"""

    instruction: str = Field(min_length=1, description="用户在试标对话中提出的修改要求")
    strategy_id: str | None = Field(
        default=None, description="当前策略 ID（缺省 endpoint_id 时从策略解析端点）"
    )
    endpoint_id: str | None = Field(
        default=None, description="可选端点配置 ID 覆盖（优先于 strategy_id）"
    )
    current_prompt: str = Field(
        default="", description="当前策略提示词正文（用于去重与风格对齐）"
    )
    session_id: str | None = Field(
        default=None, description="可选会话 ID（附带最近对话上下文）"
    )


class SummarizeRuleResponse(BaseModel):
    """POST /api/label/summarize-rule 的响应体。"""

    rule: str = Field(description="提炼后的单条简洁规则，可直接追加到提示词正文")
    model: str = Field(description="执行规则提炼的模型名")


class SettingsView(BaseModel):
    """会话当前设置。"""

    prompt_body: str | None = None
    skill_ids: list[str]
    endpoint_id: str | None = Field(
        default=None, description="会话记录的当前/临时端点配置 ID"
    )


class HistoryMessageView(BaseModel):
    """一条历史消息。"""

    role: str
    text: str
    attachment: str | None
    reasoning: str | None = Field(
        default=None,
        description="助手消息的思考过程全文（流式打标落盘；无思考为 null）",
    )
    partial: bool = Field(
        default=False,
        description="True = 断流 / 报错时落盘的半截回复（界面标注「未完成」）",
    )
    elapsed_ms: int | None = Field(
        default=None, description="本轮整轮耗时毫秒（恢复历史后仍可显示；缺省 null）"
    )
    reasoning_ms: int | None = Field(
        default=None, description="本轮思考耗时毫秒（缺省 null）"
    )
    partial_reason: str | None = Field(
        default=None,
        description=(
            "半截回复的中断原因（partial=true 时有意义）：手动停止＝「已停止」、"
            "断流 / 超时＝异常原文；正常终稿为 null"
        ),
    )
    ts: str | None = Field(
        default=None,
        description="会话事件时间戳（UTC ISO 8601；界面 meta 行的时钟数据源）",
    )
    model: str | None = Field(
        default=None,
        description="本条助手消息实际使用的模型名（试标临时换模型对比用）",
    )


class ServiceStatus(BaseModel):
    """GET /api/service 的响应体：服务运行状态（serve 启动时注入）。"""

    version: str = Field(description="服务版本")
    host: str = Field(description="监听地址")
    port: int = Field(description="监听端口")
    started_at: str = Field(description="启动时间（UTC ISO 8601）")
    log_file: str = Field(description="运行日志文件路径")


class ServiceLogs(BaseModel):
    """GET /api/service/logs 的响应体：运行日志尾部。"""

    path: str = Field(description="日志文件路径")
    exists: bool = Field(
        description="日志文件是否已存在（服务启动后首次写日志前为 false）"
    )
    content: str = Field(description="日志尾部内容（最近若干行，换行拼接）")


class ServiceBusy(BaseModel):
    """GET /api/service/busy 的响应体：现在关服务会不会打断事情。

    两路计数合起来才是「全部后台任务」这一口径：``runs`` 是各工作目录跑批活锁的持有者数
    （跨进程可读，重启后仍算得准），``tasks`` 是本进程任务管理器里的在飞任务数。
    """

    runs: int = Field(description="正在跑的批次数（活锁占用者计数）")
    tasks: int = Field(description="正在跑的后台任务数（导入／导出／清理等在飞任务）")


class SessionSnapshotResponse(BaseModel):
    """GET /api/sessions/* 的响应体（恢复会话的完整快照）。"""

    session_id: str
    settings: SettingsView
    messages: list[HistoryMessageView]
    strategy_id: str | None = Field(
        default=None, description="会话归属（策略 id / __new__ 草稿桶）；无归属为 null"
    )


class AssignStrategyRequest(BaseModel):
    """POST /api/sessions/{id}/strategy 的请求体（保存新策略时改挂草稿会话）。"""

    strategy_id: str = Field(min_length=1, description="新归属（策略 id）")


class SkillInfo(BaseModel):
    """skill 条目。"""

    id: str = Field(description="skill ID（内部稳定身份，不随改名变化）")
    name: str = Field(description="显示名（取自 SKILL.md frontmatter，可改、允许重名）")
    description: str
    enabled: bool
    body_chars: int = Field(
        description="注入正文字符数（SKILL.md + references/ 全部文件，即打标请求的注入量）"
    )
    damage_kind: (
        Literal["frontmatter-corrupt", "not-utf8", "assembly-failed"] | None
    ) = Field(
        description=(
            "损坏分类（健康包为 null）：frontmatter-corrupt＝frontmatter 解析不过"
            "（可修复——详情里改名称/描述保存即自愈）；not-utf8＝包内文本不是合法 "
            "UTF-8（不可修复——去磁盘另存）；assembly-failed＝包体组装失败等其他损坏"
            "（不可修复）"
        )
    )
    damage_file: str = Field(
        description="损坏涉及的包内相对路径（如 references/h3.md）；健康包为空串",
    )


class SkillTranscodeInfo(BaseModel):
    """导入时被转码成 UTF-8 的一个文件。"""

    path: str = Field(description="包内相对路径")
    from_encoding: str = Field(description="探测出的原编码")


class SkillCreateRequest(BaseModel):
    """POST /api/skills 的请求体：新建空白技能包。"""

    name: str = Field(description="技能显示名（非空，允许重名）")
    description: str = Field(default="", description="技能说明（可空）")
    body: str = Field(default="", description="SKILL.md 初始正文（可空）")


class SkillRenameRequest(BaseModel):
    """POST /api/skills/{id}/rename 的请求体。"""

    new_name: str = Field(description="新显示名（可改、允许重名）")


class SkillFileInfo(BaseModel):
    """技能包内单个文件的条目（预览清单用）。"""

    path: str = Field(
        description="包内相对路径（POSIX 风格，如 SKILL.md、references/h3.md）"
    )
    role: str = Field(
        description="角色：skill=注入源 / reference=参考资料（两者可预览）；"
        "asset、script、other=不参与注入且不可预览"
    )
    previewable: bool = Field(description="是否可通过文件内容端点预览")


class SkillFilesResponse(BaseModel):
    """GET /api/skills/{id}/files 的响应体。"""

    id: str
    name: str
    files: list[SkillFileInfo]


class SkillFileContent(BaseModel):
    """GET /api/skills/{name}/files/{path} 的响应体——UTF-8 文本内容。"""

    path: str
    content: str


class SkillImportRequest(BaseModel):
    """POST /api/skills/import 的请求体。"""

    path: str = Field(description="skill 目录的本地路径（服务端可访问）")


class SkillFileSaveRequest(BaseModel):
    """保存技能文本文件，并核对编辑时的原始内容。"""

    model_config = ConfigDict(extra="forbid", strict=True)

    content: str
    original_content: str
    description: str | None = None


class SkillImportResponse(BaseModel):
    """导入结果。"""

    id: str = Field(description="新 skill 的稳定 ID（后续寻址用）")
    name: str
    description: str
    enabled: bool
    total_bytes: int
    damage_kind: (
        Literal["frontmatter-corrupt", "not-utf8", "assembly-failed"] | None
    ) = Field(
        description=(
            "损坏分类：包以「损坏行」入库时非 null（现役只会有 frontmatter-corrupt"
            "——frontmatter 解析不过，详情里改名称/描述保存即自愈）；正常导入为 null"
        )
    )
    import_error: str | None = Field(
        description="损坏原因全文（damage_kind 非 null 时有值，供前端呈现）；正常导入为 null"
    )
    transcoded: list[SkillTranscodeInfo] = Field(
        description="导入时被转码成 UTF-8 的文件清单（原编码已探测）；未发生转码为空表"
    )


class EndpointRequestParams(BaseModel):
    """一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。

    所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认）。
    """

    temperature: float | None = Field(
        default=None, ge=0, description="采样温度；null = 不传（用端点默认）"
    )
    top_p: float | None = Field(
        default=None, ge=0, description="核采样阈值；null = 不传"
    )
    max_tokens: int | None = Field(
        default=None, ge=1, description="输出 token 上限；null = 不传"
    )
    enable_thinking: bool | None = Field(
        default=None,
        description="思考模式开关（一等参数）；null = 不传（跟随模型默认）。"
        "按 SiliconFlow / DashScope 官方口径进请求体顶层；"
        "仅部分模型支持（Qwen3.x / DeepSeek-V3.2+ / GLM / Kimi 等），"
        "不支持的模型会收到端点 400",
    )
    extra_body: dict[str, object] | None = Field(
        default=None,
        description="端点专有参数透传（openai SDK 的 extra_body，原样转发不解释）；"
        "null = 不传。厂商文档里的专有参数（如 reasoning_effort）放这里；"
        "与 enable_thinking 同名时一等参数优先",
    )
    timeout_seconds: float | None = Field(
        default=None, gt=0, description="单次请求超时秒数；null = 用内置默认（120）"
    )
    max_retries: int | None = Field(
        default=None, ge=0, description="失败自动重试次数；null = 用内置默认（2）"
    )


class EndpointTestRequest(BaseModel):
    """POST /api/endpoints/test 的请求体：用表单当前值探测连通性（不必先保存）。"""

    base_url: str = Field(description="端点根地址")
    model: str = Field(description="模型名")
    api_format: str = Field(
        default=SUPPORTED_API_FORMAT,
        description="API 调用格式（一期仅 OpenAI Chat Completions；与受支持格式不符直接判失败）",
    )
    api_key: str | None = Field(
        default=None,
        description="密钥；缺省先回落环境变量 DSF_API_KEY，再回落该配置已存密钥",
    )
    id: str | None = Field(
        default=None,
        description="配置 ID（回落该配置已存密钥时用它定位；缺省 = 表单密钥与环境变量通道）",
    )
    request_params: EndpointRequestParams | None = Field(
        default=None,
        description="表单当前的高级参数（生成参数随探测一起发；传输参数由探测专用值覆盖）",
    )


class EndpointTestResult(BaseModel):
    """POST /api/endpoints/test 的响应体：探测结果（HTTP 恒 200，成败看 ok）。"""

    ok: bool = Field(description="是否连通")
    message: str = Field(description="结果说明（失败时为分类后的可操作提示）")
    latency_ms: float = Field(description="请求耗时（毫秒；未发出请求时为 0）")
    effective_params: dict[str, object] | None = Field(
        default=None,
        description="本次探测实际发出的关键参数回显（model/stream/max_tokens/生成参数；探测专用传输参数不在此列）",
    )


class EndpointConfigSummary(BaseModel):
    """端点配置概要——列表 / 创建 / 更新的响应体，密钥只报有无、绝不回内容。"""

    # 由存储层的数据类按属性取值（`model_validate(info)`），api 层不再重抄一遍字段名——
    # 抄本会在「模型加了字段、搬运忘了改」时把每个请求打成 500。契约仍是下面这张字段表。
    model_config = ConfigDict(from_attributes=True)

    id: str = Field(description="配置 ID（内部稳定身份，目录名即 ID，不随改名变化）")
    name: str = Field(description="显示名（可改、允许重名）")
    base_url: str = Field(description="端点地址")
    model: str = Field(description="模型名")
    api_format: str = Field(
        description="API 调用格式（一期仅 OpenAI Chat Completions）"
    )
    has_api_key: bool = Field(description="是否已存密钥（只报有无）")
    request_params: EndpointRequestParams = Field(
        description="已设置的请求参数（生成 + 传输）；未设置的键为 null"
    )


class EndpointCreateRequest(BaseModel):
    """POST /api/endpoints 的请求体——新增一套配置；api_key 缺省暂不配置（可用环境变量兜底）。"""

    name: str = Field(description="配置名（即目录名，1–64 字符、不含路径保留字符）")
    base_url: str
    model: str
    api_key: str | None = None
    api_format: str = SUPPORTED_API_FORMAT
    request_params: EndpointRequestParams | None = Field(
        default=None,
        description="请求参数（生成 + 传输）；缺省 = 全不设（用默认值）",
    )


class EndpointUpdateRequest(BaseModel):
    """PUT /api/endpoints/{name} 的请求体——api_key 缺省沿用已存密钥（不强迫重输）。"""

    base_url: str
    model: str
    api_key: str | None = None
    api_format: str = SUPPORTED_API_FORMAT
    new_name: str | None = Field(
        default=None,
        description="新配置名（改名）；null = 不改名。字段更新成功后再执行改名",
    )
    request_params: EndpointRequestParams | None = Field(
        default=None,
        description="请求参数（生成 + 传输）；缺省 = 沿用已有参数不变；"
        "提供 = 整体替换（未提供的参数键视为清除）",
    )


class Problem(BaseModel):
    """RFC 9457 problem+json 错误体——全库统一的错误形状。

    扩展字段（occupier / field / 冲突清单等）由各错误在响应里按需附加，不进本模型。
    """

    type: str = Field(description="机器可读的错误类别 slug（如 task-not-found）")
    title: str = Field(description="人读的短语概括")
    status: int = Field(description="HTTP 状态码（与响应状态一致）")
    detail: str = Field(description="中文可操作消息——下一步该做什么")


class ScanPreviewItem(BaseModel):
    """扫描预览里一个「不会成为条目」的文件（与条目视图的未导入行同源同形）。"""

    name: str = Field(description="文件名")
    media: str = Field(description="媒体形态：image / video / file")
    reason: str = Field(description="不会成为条目的原因（标准措辞）")
    size: int = Field(description="文件字节数")
    limit: int | None = Field(
        default=None, description="该档大小上限；只有超限那一类有值"
    )


class ScanPreviewView(BaseModel):
    """扫描预览响应体，两个入口共用同一形状。

    回答「会吃多少、收哪些、不收哪些、为什么」：

    - `GET /api/filesystem/source-scan?path=`——新建批次表单的扫描钮，对着**还没登记的
      素材来源目录**算：total 是会被导入的素材数，unimported 只有「扩展名不支持／超出
      大小上限」两类（没有册，也就没有「未登记」）。
    - `GET /api/workdirs/{wid}/scan-preview`——导入弹窗对着**已登记的工作目录**算：
      total 数「登记在册且在盘」的素材，unimported 另含「未登记」那类。
    """

    total: int = Field(description="会被处理（导入／打标）的素材总数")
    images: int = Field(description="其中图片数")
    videos: int = Field(description="其中视频数")
    unimported: list[ScanPreviewItem] = Field(description="不会成为条目的文件清单")


class WorkdirInfo(BaseModel):
    """工作目录注册表条目——GET /api/workdirs 列表与详情的响应体。"""

    model_config = ConfigDict(from_attributes=True)

    id: str = Field(description="wid 短 ID（注册表主键，迁移后不变）")
    path: str = Field(description="工作目录的规范绝对路径")
    title: str = Field(description="显示名（默认 = 目录名，可改、允许重名）")
    last_used_at: float = Field(description="最后使用时刻（Unix 秒，UTC）")


class WorkdirStatsView(BaseModel):
    """工作目录统计——当前素材清单的真实数量与字节数。"""

    asset_count: int = Field(description="当前素材条目数（同主干多扩展只计当前一个）")
    asset_bytes: int = Field(description="当前素材字节数（不包含产物与 .dsf）")


class WorkdirCreateRequest(BaseModel):
    """POST /api/workdirs 的请求体：登记工作目录（可选带初始导入）。

    带来源目录 = 复制导入（素材被复制进工作目录，初始导入）；不带 = 就地采用
    （直接使用目录内素材，不复制）。两种都会扫描 + 登记导入记录，均为长任务。
    """

    path: str = Field(description="工作目录绝对路径（服务端本地）")
    title: str = Field(default="", description="显示名；缺省 = 目录名")
    source: str | None = Field(
        default=None,
        description="原始素材目录；提供 = 复制导入，缺省 = 就地采用。"
        "来源须与工作目录不同且互不嵌套",
    )


class WorkdirCreateAccepted(BaseModel):
    """POST /api/workdirs 的 202 受理响应：任务句柄 + 已登记的工作目录条目。"""

    task_id: str = Field(description="导入任务句柄（GET /api/tasks/{id} 轮询）")
    workdir: WorkdirInfo = Field(description="已登记（或复用）的工作目录条目")


class WorkdirImportRequest(BaseModel):
    """POST /api/workdirs/{wid}/imports 的请求体：补充导入。"""

    source: str | None = Field(
        default=None,
        description="原始素材目录（须与工作目录不同且互不嵌套）；省略则就地补登记",
    )
    names: list[str] | None = Field(
        default=None, description="只导入指定文件名；省略则全量扫描"
    )
    force_names: list[str] = Field(
        default_factory=list,
        description="异名同容时仍按新名强制导入的源文件名清单；缺省 = 全部默认跳过",
    )


class ImportAccepted(BaseModel):
    """POST /api/workdirs/{wid}/imports 的 202 受理响应：任务句柄。"""

    task_id: str = Field(description="导入任务句柄（GET /api/tasks/{id} 轮询）")


class WorkdirRelocateRequest(BaseModel):
    """迁移工作目录到一个空目录（尚不存在，或已存在但为空）。"""

    model_config = ConfigDict(extra="forbid")

    path: str = Field(description="目标绝对路径（必须为空目录或尚不存在）")


class WorkdirRelocateAccepted(BaseModel):
    """迁移任务受理响应。"""

    task_id: str = Field(description="迁移任务句柄（GET /api/tasks/{id} 轮询）")


class WorkdirCleanupRetryRequest(BaseModel):
    """重试清理迁移后仍占用的旧目录。"""

    model_config = ConfigDict(extra="forbid")

    old_path: str = Field(description="迁移结果返回的旧目录绝对路径")
    confirm_changed: bool = Field(
        default=False,
        description="旧目录在迁移后被改动过时，是否已由用户二次确认（格 16）",
    )


class WorkdirCleanupRetryResult(BaseModel):
    """旧目录重试清理结果；仍占用时 cleanup_pending 为 true。"""

    old_path: str = Field(description="旧目录绝对路径")
    cleanup_pending: bool = Field(description="旧目录是否仍未清理")


class WorkdirRelocationStatus(BaseModel):
    """迁移中断后的持久状态。"""

    old_path: str = Field(description="迁移记录中的原目录绝对路径")
    path: str = Field(description="迁移记录中的目标目录绝对路径")
    status: Literal["cleanup-pending", "copy-retained", "location-changed"] = Field(
        description="待清理旧位置 / 保留副本 / 注册表位置已变化"
    )


class WorkdirAbandonRequest(BaseModel):
    """放弃这次迁移：②类删副本、③类退回原目录，都按记录证明的路径处置。"""

    model_config = ConfigDict(extra="forbid")

    path: str = Field(description="②类＝未切换的副本路径；③类＝要退回的原目录路径")


class WorkdirAbandonResult(BaseModel):
    """放弃迁移后的落点：界面按这句回读当前注册路径。"""

    path: str = Field(description="处置后该工作目录的注册绝对路径")


class WorkdirRelocationEvidence(BaseModel):
    """处置未完结迁移前给界面的一句话：四个判据决定弹窗画哪一格。"""

    old_present: bool = Field(description="旧目录仍在盘上")
    old_changed: bool = Field(
        description="旧目录内容与迁移记录不一致（新增／缺失／大小变了）"
    )
    old_replaced: bool = Field(
        description="旧路径现在指的是另一个目录（同名重建过），与迁移记录不是同一份数据"
    )
    target_in_use: bool = Field(
        description="新目录已投入使用（内容变动或已有运行记录），不可退回"
    )


class ImportFileRecord(BaseModel):
    """导入记录里的单个文件：文件名 + 导入时的内容哈希。"""

    name: str = Field(description="文件名（工作目录内的平铺文件名）")
    sha256: str = Field(description="导入时内容哈希（SHA-256 十六进制）")


class ImportRecord(BaseModel):
    """一条导入记录（``.dsf/imports.jsonl`` 一行）——素材出身的载体。

    素材的出身 = 包含它的最近一次导入记录；同一素材多次导入取最近一次。
    就地采用的来源路径 = 工作目录自身。
    """

    imported_at: str = Field(description="导入时刻（UTC ISO 8601）")
    source: str = Field(description="来源目录路径（就地采用 = 工作目录自身）")
    files: list[ImportFileRecord] = Field(description="本次登记的文件清单")
    kind: Literal["import", "rebuild"] = Field(
        default="import", description="普通追加导入，或重建当前登记集合的快照"
    )


# --------------------------------------------------------------------------
# 策略库（用户级组合清单）
# --------------------------------------------------------------------------


class StrategyView(BaseModel):
    """库策略条目——列表 / 详情 / 创建 / 更新的响应体。"""

    id: str = Field(description="库策略 ID（内部稳定标识，改名不变）")
    name: str = Field(description="显示名（可改、允许重名）")
    description: str = Field(description="说明文字")
    endpoint_id: str = Field(description="端点配置 ID 引用")
    prompt_body: str = Field(default="", description="内嵌基础提示词正文")
    skill_ids: list[str] = Field(description="启用 Skill ID 引用清单（有序）")
    endpoint_name: str = Field(
        default="",
        description="引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准）",
    )
    skill_names: list[str] = Field(
        default_factory=list,
        description="引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序）",
    )
    available: bool = Field(description="引用健康度：全部引用现存在才可用")
    missing_refs: list[str] = Field(description="缺失引用的可读描述（健康时为空）")
    body_chars: int = Field(
        description="注入正文字符数（内嵌提示词正文 + 引用的启用 Skill 注入全文）"
    )
    damaged: bool = Field(
        default=False,
        description="库策略文件损坏标记：True = 条目由损坏文件降级而来",
    )
    created_at: str = Field(description="创建时刻（UTC ISO 8601）")
    updated_at: str = Field(description="最近更新时刻（UTC ISO 8601）")


class StrategySaveRequest(BaseModel):
    """POST /api/strategies 与 PUT /api/strategies/{id} 的请求体（组合整体替换）。"""

    name: str = Field(description="显示名（非空）")
    description: str = Field(default="", description="说明文字")
    endpoint_id: str = Field(description="端点配置 ID（必须已存在）")
    prompt_body: str = Field(default="", description="内嵌基础提示词正文")
    skill_ids: list[str] = Field(
        default_factory=list, description="启用 Skill ID 清单（必须已存在）"
    )


class StrategyRebindRequest(BaseModel):
    """POST /api/strategies/{id}/rebind 的请求体：缺失引用的「重新指定」。"""

    endpoint_id: str | None = Field(
        default=None, description="新的端点配置 ID；缺省 = 不变"
    )
    skill_ids: list[str] | None = Field(
        default=None, description="新的 Skill ID 清单（整体替换）；缺省 = 不变"
    )

    @model_validator(mode="after")
    def _at_least_one(self) -> StrategyRebindRequest:
        """至少指定一个引用位，否则这次调用没有语义。"""
        if self.endpoint_id is None and self.skill_ids is None:
            raise ValueError(
                "至少提供一个要重新指定的引用位（endpoint_id / skill_ids 之一）。"
            )
        return self


# --------------------------------------------------------------------------
# 批次（= 策略 × 工作目录）
# --------------------------------------------------------------------------


class BatchView(BaseModel):
    """批次摘要——列表 / 详情 / 配置补丁 / 停用召回的响应体。

    组合全文在快照文件（.dsf/strategies/sN.json），本视图只带元数据；
    product_count 供删除确认弹窗展示「将删多少个产物」。
    """

    id: str = Field(description="批次标识（sN 形式，如 s1）")
    seq: int = Field(description="序号（只增不复用）")
    name: str = Field(description="策略显示名（纯显示别名，可改、允许重名）")
    description: str = Field(description="说明文字")
    active: bool = Field(
        description="是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项）"
    )
    created_at: str = Field(description="创建时刻（UTC ISO 8601）")
    benchmark: bool = Field(
        description="基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次）"
    )
    product_count: int = Field(description="该批次现有产物 txt 数")
    run_status: str | None = Field(
        default=None,
        description="最近一次运行的状态（completed / interrupted / failed / running）；无运行记录为 null",
    )
    run_done: int | None = Field(
        default=None,
        description="最近一次运行的已尝试条数（下拉进度分子，与分母「计划」同源闭合进度环）；无运行记录为 null",
    )
    run_total: int | None = Field(
        default=None,
        description="最近一次运行的计划条数（下拉进度分母）；无运行记录为 null",
    )


class StrategyReferenceView(BaseModel):
    """GET /api/strategies/{id}/references 的单条引用：应用了该库策略的一个批次。

    copy-on-apply 的出身记录——批次持有创建时刻的副本，库的后续改动不影响它们；
    本清单只作「已被 N 个批次应用」的提示，不参与任何运行判定。
    """

    workdir_id: str = Field(description="工作目录标识")
    workdir_title: str = Field(description="工作目录显示名")
    seq: int = Field(description="批次序号")
    batch_name: str = Field(description="批次显示名")


class SnapshotTextView(BaseModel):
    """快照中的提示词或 Skill 全文。"""

    model_config = ConfigDict(strict=True)
    name: str
    body: str
    sha256: str


class SnapshotFileView(BaseModel):
    """快照里 Skill 包的一份文本文件：包内路径、全文与该文件自己的哈希（文件级冻结）。"""

    model_config = ConfigDict(strict=True)
    path: str
    body: str
    sha256: str


class SnapshotSkillView(BaseModel):
    """快照里的 Skill：按文件给出（序 = 注入序，SKILL.md 恒在首）。"""

    model_config = ConfigDict(strict=True)
    name: str
    files: list[SnapshotFileView]


class SnapshotEndpointView(BaseModel):
    """快照端点的公开配置白名单，不返回凭据字段。

    id 仅 ID 化（2026-09-23）之后建的批次携带——旧快照没有这个键，视图按 None 呈现。
    """

    model_config = ConfigDict(strict=True)
    id: str | None = None
    name: str
    base_url: str
    model: str
    api_format: str
    request_params: dict[str, object]
    sha256: str


class BatchSnapshotView(BaseModel):
    """批次快照全文与最近一次运行的文件哈希比对。"""

    endpoint: SnapshotEndpointView
    prompt: SnapshotTextView
    skills: list[SnapshotSkillView]
    built_at: str
    tool_version: str
    sha256: str
    recorded_sha256: str | None
    changed: bool


class BatchCreateRequest(BaseModel):
    """POST /api/workdirs/{wid}/batches 的请求体：新建批次。

    type = library：从库策略 copy-on-apply（id 必填；name / description 缺省
    沿用库策略）；type = scratch：从零配置（name / endpoint / prompt 必填）。
    """

    type: str = Field(
        description="新建方式：library（应用库策略）或 scratch（从零配置）"
    )
    id: str | None = Field(
        default=None, description="库策略 ID（type = library 时必填）"
    )
    name: str | None = Field(
        default=None, description="显示名；library 缺省沿用库策略名，scratch 必填"
    )
    description: str | None = Field(
        default=None, description="说明文字；library 缺省沿用库策略"
    )
    endpoint_id: str | None = Field(
        default=None, description="端点配置 ID（scratch 必填）"
    )
    prompt_body: str | None = Field(
        default=None, description="基础提示词正文（scratch 必填）"
    )
    skill_ids: list[str] | None = Field(
        default=None, description="启用 Skill ID 清单（scratch 可缺省 = 空）"
    )

    @model_validator(mode="after")
    def _by_type(self) -> BatchCreateRequest:
        """按 type 校验必填组合（缺了当场 422，不到业务层才发现）。

        三句都是「正常操作走不到」的兜底（前端 `valid` 已拦），故按界面上说人话的口径写：
        报的是用户看得见的东西（策略名／端点／提示词），不是裸字段名。
        """
        if self.type == "library":
            if not self.id:
                raise ValueError("库策略还没选定。")
            return self
        if self.type == "scratch":
            labels = {"name": "策略名", "endpoint_id": "端点", "prompt_body": "提示词"}
            missing = [
                labels[field_name]
                for field_name in ("name", "endpoint_id", "prompt_body")
                if getattr(self, field_name) is None
            ]
            if missing:
                raise ValueError("从零配置时" + "、".join(missing) + "还没选。")
            return self
        raise ValueError("策略来源只能是从零配置或库策略。")


class BatchUpdateRequest(BaseModel):
    """PATCH /api/workdirs/{wid}/batches/{sN} 的请求体：改名 / 描述。

    组合不可改（工作目录下的策略是库策略的应用副本，想换组合 = 新建批次）；
    未声明字段一律拒绝，让「发错字段」当场 422 而不是被静默忽略。
    """

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, description="显示名；缺省 = 不变")
    description: str | None = Field(default=None, description="说明文字；缺省 = 不变")


class ExclusionsRequest(BaseModel):
    """排除名单增删的请求体：条目数组（素材主干）。"""

    items: list[str] = Field(description="条目清单（素材主干，如 cat_001）")


class ExclusionsView(BaseModel):
    """排除名单现状（增删动作都返回全量名单，前端以响应为准）。"""

    id: str = Field(description="批次标识（sN 形式）")
    seq: int = Field(description="序号")
    items: list[str] = Field(description="当前排除名单（追加序）")


# --------------------------------------------------------------------------
# 跑批（runs 执行器的 HTTP 面）
# --------------------------------------------------------------------------


class RunStartRequest(BaseModel):
    """启动跑批的请求体。"""

    mode: RunMode = Field(
        description="full = 全量打未完成的条目；retry = 只打重试列表快照"
    )
    items: list[str] | None = Field(
        default=None,
        min_length=1,
        description="retry 模式的可选明确条目；省略时使用整份重试名单",
    )

    @model_validator(mode="after")
    def validate_retry_selection(self) -> RunStartRequest:
        """明确条目只能用于重试，防止全量运行静默忽略选择。"""
        if self.items is not None and self.mode != "retry":
            raise ValueError("items 只可用于 retry 模式")
        return self


class RunAccepted(BaseModel):
    """跑批受理响应（202）：后台线程已受理，进度走 current / SSE。"""

    run_id: str = Field(description="运行 id（.dsf/runs/ 下的目录名）")


class RunStopRequest(BaseModel):
    """停止跑批的请求体：两档停法（2026-10-06 用户裁「立即中断／等条目完成」两档）。"""

    mode: Literal["graceful", "immediate"] = Field(
        default="graceful",
        description=(
            "graceful＝等当前条目打到安全点再停；immediate＝掐断在途生成"
            "（当前条目不记账、不落半截产物，下次续跑重打这一条）"
        ),
    )


class RunStatusView(BaseModel):
    """当前运行的进度快照（GET current 的响应体）。"""

    run_id: str = Field(description="运行 id")
    batch: int = Field(description="批次序号（sN 的 N——防止跨批次误读进度）")
    mode: str = Field(description="full | retry")
    status: str = Field(
        description="running | completed | interrupted | failed（failed = 启动失败）"
    )
    counters: dict[str, int] = Field(
        description="计数（planned / attempted / succeeded / failed / skipped）"
    )
    current_item: str | None = Field(description="正在（或最近一次）处理的素材主干")
    error: str | None = Field(description="启动失败的原因；正常运行为 null")


class RetryListRequest(BaseModel):
    """重试列表加入的请求体：条目数组（素材主干）。"""

    items: list[str] = Field(description="条目清单（素材主干，如 cat_001）")


class RetryListView(BaseModel):
    """重试列表现状（加入 / 移出 / 清空都返回全量名单，前端以响应为准）。"""

    id: str = Field(description="批次标识（sN 形式）")
    seq: int = Field(description="序号")
    items: list[str] = Field(description="当前重试名单（名单顺序即重试顺序）")


# --------------------------------------------------------------------------
# 条目视图（打标页左列六分组）
# --------------------------------------------------------------------------

#: 行的媒体形态（界面据此选图标）。
ItemMedia = Literal["image", "video", "file"]

#: 条目的状态位。前四个互斥（design「缺失立为第四个条目状态位」），
#: unimported 不是条目状态——它是「未导入」分组里那些文件的行状态。
ItemStatus = Literal["queued", "done", "failed", "missing", "unimported"]


class ItemRowView(BaseModel):
    """左列的一行——六分组共用一个行形状，用不上的字段为 null。

    共用一个形状是为了界面不必为每个分组各写一套解析；字段按行类别分工：
    未完成行带 attempt / reason_code / message，缺失行带 source / recoverable，
    未导入行带 reason / size / limit。
    """

    item: str = Field(description="条目身份 = 素材主干（不含扩展名）")
    name: str = Field(description="展示用文件名（含扩展名）")
    media: ItemMedia = Field(description="媒体形态（界面选图标）")
    status: ItemStatus = Field(description="状态位")
    can_retry: bool = Field(
        description="能否加入重试列表——False 时界面置灰（排队中无可重试、"
        "缺失要先补素材、不可重试失败要先解决格式问题）",
    )
    in_retry: bool = Field(description="是否已在重试列表（叠加标记「已排重试」）")
    attempt: int | None = Field(
        default=None, description="未完成行：最近一次的尝试序号（1–4）"
    )
    reason_code: str | None = Field(
        default=None, description="未完成行：失败原因码（两类原因码清单）"
    )
    message: str | None = Field(
        default=None, description="未完成行：失败原因（人读，来自运行流水）"
    )
    source: str | None = Field(
        default=None,
        description="缺失行：来源文件的完整路径（悬停提示与「从别处导入」用）",
    )
    recoverable: bool | None = Field(
        default=None,
        description="缺失行：来源那儿是否还有这份素材（决定「重新导入」可不可点）",
    )
    reason: str | None = Field(
        default=None,
        description="未导入行：原因（标准措辞——扩展名不支持 / 超出大小上限 / 未登记）",
    )
    size: int | None = Field(default=None, description="未导入行：文件字节数")
    limit: int | None = Field(
        default=None, description="未导入行：该档大小上限（只有超限那一类有值）"
    )


class ItemListView(BaseModel):
    """条目视图响应（GET items）：六个分组恒在，空组给空列表。

    分组键固定六个：queued / done / failed / missing（四个互斥状态位）、
    retry（叠加标记的聚合视图，条目同时留在自己的状态分组里）、
    unimported（素材级待办清单，不属于条目）。各组计数 = 该组行数。
    """

    batch: int = Field(description="批次序号（防把 s2 的视图渲染进 s1 的列表）")
    query: str = Field(description="生效的搜索词（空串 = 没过滤）")
    groups: dict[str, list[ItemRowView]] = Field(description="分组键 → 该组的行")


# --------------------------------------------------------------------------
# 导出（export 打包域）
# --------------------------------------------------------------------------


class ExportPlanRow(BaseModel):
    """导出计划里的一条记录：将入包带输出名，被排除带具体原因。"""

    item: str = Field(description="素材主干（导入顺序的唯一引用）")
    name: str = Field(description="工作目录中的素材文件名")
    asset_name: str | None = Field(
        default=None, description="顺序重命名后的素材文件名；不重命名 = 原名"
    )
    caption_name: str | None = Field(
        default=None,
        description="顺序重命名后的 caption 文件名；不重命名 = 素材主干.txt",
    )
    asset_bytes: int = Field(default=0, description="素材字节数")
    caption_bytes: int = Field(default=0, description="caption 字节数")
    integrity: Literal["valid", "changed", "unknown", "missing", "unreadable", None] = (
        Field(default=None, description="素材完整性结论（排除行可为 null）")
    )
    reason: str | None = Field(default=None, description="被排除的具体原因")
    source: str | None = Field(
        default=None,
        description="缺失行的来源文件全路径（其余行为 null）；界面据此决定「重新导入」还是「重新指定」",
    )
    recoverable: bool | None = Field(
        default=None,
        description="来源那儿还有没有这份素材（null＝本行不是缺失行）",
    )
    name_conflict: bool = Field(
        default=False,
        description="关态同名行（仅大小写不同）标记：仍入包，界面行内挂琥珀提示（2026-10-13 稿㉑）",
    )


class ExportPlanView(BaseModel):
    """当前批次的导出计划（状态 / 条数 / 体积与将入包、被排除清单）。"""

    batch: int = Field(description="批次序号（sN 的 N）")
    sequential: bool = Field(description="是否启用顺序重命名（默认开启）")
    included: list[ExportPlanRow] = Field(description="将入包的配对")
    excluded: list[ExportPlanRow] = Field(description="排除记录与原因")
    total_bytes: int = Field(description="未压缩的字节总计")
    non_ascii_names: bool = Field(
        description="关闭顺序重命名后，将入包素材是否含非 ASCII 文件名"
    )


class ExportStartRequest(BaseModel):
    """启动打包的请求体。"""

    model_config = ConfigDict(extra="forbid")

    batch: str = Field(description="所选批次标识（sN）")
    mode: Literal["current"] = "current"
    sequential: bool = Field(
        default=True, description="顺序重命名；关闭时保留原文件名并检查非 ASCII 风险"
    )


class ExportAccepted(BaseModel):
    """打包任务受理响应。"""

    task_id: str = Field(description="任务句柄（GET /tasks/{id} 轮询）")


# —— 评测域（工作目录直挂 .dsf/eval/，零批次、零快照） ——


class EvalDimensionPayload(BaseModel):
    """一条评测维度：名称 + 刻度。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="维度名（如 场景描述 / 画面风格 / 无幻觉）")
    kind: Literal["score5", "binary"] = Field(
        description="刻度：score5 = 五档评分（1–5）；binary = 是非判断（true/false）"
    )


class EvalConfigPayload(BaseModel):
    """工作目录的评测配置（与 .dsf/eval/config.json 同形）。"""

    model_config = ConfigDict(extra="forbid")

    candidates: list[int] = Field(
        default=[],
        description="候选打标批次序号列表（sN 的 N，≥1、不重复）",
    )
    judge_strategy_id: str | None = Field(
        default=None,
        description="裁判策略库 ID（仅 AI 跑评测时需要）",
    )
    mode: Literal["dimension", "pairwise", "both"] = Field(
        default="dimension",
        description="评测模式：dimension = 维度评分；pairwise = 两两对比；both = 两者都跑",
    )
    dimensions: list[EvalDimensionPayload] = Field(
        default=[],
        description="评测维度列表（dimension / both 模式下至少 1 个）",
    )
    low_score_threshold: float = Field(
        default=3.5,
        ge=1.0,
        le=5.0,
        description="低分线阈值（1.0–5.0，默认 3.5；低于此分的素材进入待复查列表）",
    )


class EvalRunRequest(BaseModel):
    """POST /api/workdirs/{wid}/eval/run 的可选请求体。"""

    model_config = ConfigDict(extra="forbid")

    force: bool = Field(
        default=False,
        description="是否强制重跑已有 AI 记录（默认 false，按增量跳过已评条目）",
    )


class EvalRunStatusView(BaseModel):
    """评测运行状态（GET /eval/run 轮询与 POST /eval/run 返回）。"""

    status: Literal["idle", "running", "completed", "interrupted", "failed"] = Field(
        description="运行状态"
    )
    total: int = Field(description="本次计划评测任务总数")
    done: int = Field(description="已完成任务数")
    failed: int = Field(description="失败任务数")
    started_at: str | None = Field(default=None, description="开始时刻（UTC ISO 8601）")
    finished_at: str | None = Field(
        default=None, description="结束时刻（UTC ISO 8601）"
    )
    error: str | None = Field(default=None, description="失败或中断说明")


class ManualScoreRequest(BaseModel):
    """PUT /api/workdirs/{wid}/eval/manual-scores 的请求体。"""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["dimension", "pairwise"] = Field(
        description="dimension = 单批次维度打分；pairwise = 两两对比判定"
    )
    item: str = Field(description="素材主干名")
    batch_seq: int | None = Field(
        default=None, description="被测批次序号（kind = dimension 时必填）"
    )
    scores: dict[str, StrictBool | StrictInt] | None = Field(
        default=None,
        description="维度分值映射：score5 为 1–5 整数，binary 为布尔值（kind = dimension 时必填）",
    )
    pair_a: int | None = Field(
        default=None, description="对比 A 侧批次序号（kind = pairwise 时必填）"
    )
    pair_b: int | None = Field(
        default=None, description="对比 B 侧批次序号（kind = pairwise 时必填）"
    )
    winner: Literal["a", "b", "tie"] | None = Field(
        default=None, description="对比胜者 a / b / tie（kind = pairwise 时必填）"
    )
    reason: str = Field(default="", description="打分理由（选填）")


class ManualScoreView(BaseModel):
    """单条写入后的人工打分记录。"""

    kind: Literal["dimension", "pairwise"] = Field(description="记录类型")
    source: Literal["ai", "human"] = Field(description="打分来源")
    item: str = Field(description="素材主干名")
    batch_seq: int | None = Field(default=None, description="被测批次序号（dimension）")
    scores: dict[str, bool | int] | None = Field(
        default=None, description="维度分值（dimension）"
    )
    pair_a: int | None = Field(default=None, description="规范序较小批次号（pairwise）")
    pair_b: int | None = Field(default=None, description="规范序较大批次号（pairwise）")
    winner: Literal["a", "b", "tie"] | None = Field(
        default=None, description="规范序下的胜者（pairwise）"
    )
    reason: str = Field(default="", description="理由")
    updated_at: str = Field(description="记录时刻（UTC ISO 8601）")


class CandidateSummaryView(BaseModel):
    """单个候选批次的实时汇总指标（AI 与人工分离）。"""

    batch_seq: int = Field(description="候选批次序号")
    batch_name: str = Field(description="候选批次显示名")
    ai_dimension_avgs: dict[str, float] = Field(
        description="AI 维度均值（score5 为均分，binary 为通过率 0–1）"
    )
    human_dimension_avgs: dict[str, float] = Field(
        description="人工维度均值（score5 为均分，binary 为通过率 0–1）"
    )
    ai_overall_avg: float | None = Field(
        default=None, description="AI 综合均分（仅聚合 score5 维度）"
    )
    human_overall_avg: float | None = Field(
        default=None, description="人工综合均分（仅聚合 score5 维度）"
    )
    ai_wins: int = Field(description="AI 两两对比胜场")
    ai_losses: int = Field(description="AI 两两对比负场")
    ai_ties: int = Field(description="AI 两两对比平局")
    ai_win_rate: float | None = Field(
        default=None, description="AI 胜率（胜 / 总场次）"
    )
    human_wins: int = Field(description="人工两两对比胜场")
    human_losses: int = Field(description="人工两两对比负场")
    human_ties: int = Field(description="人工两两对比平局")
    human_win_rate: float | None = Field(
        default=None, description="人工胜率（胜 / 总场次）"
    )
    ai_scored_items: int = Field(description="AI 已评素材数")
    human_scored_items: int = Field(description="人工已评素材数")
    total_items: int = Field(description="该候选批次可评测素材总数")


class ItemDimensionScoreView(BaseModel):
    """单条素材在某批次下的维度打分详情。"""

    scores: dict[str, bool | int] = Field(description="经当前配置投影后的维度分值")
    reason: str = Field(description="理由")
    updated_at: str = Field(description="更新时刻（UTC ISO 8601）")


class ItemPairwiseScoreView(BaseModel):
    """单条素材的一组两两对比结果（规范序 pair_a < pair_b）。"""

    pair_a: int = Field(description="较小批次序号")
    pair_b: int = Field(description="较大批次序号")
    winner: Literal["a", "b", "tie"] = Field(description="胜者")
    reason: str = Field(description="理由")
    updated_at: str = Field(description="更新时刻（UTC ISO 8601）")


class EvalItemSummaryView(BaseModel):
    """单条可评测素材的实时摘要与打分明细。"""

    item: str = Field(description="素材主干名")
    name: str = Field(description="素材文件名")
    media: str = Field(description="媒体类型（image / video）")
    captions: dict[str, str | None] = Field(
        description="各候选批次（字符串化序号）的产物文本，缺失为 null"
    )
    ai_dimensions: dict[str, ItemDimensionScoreView] = Field(
        description="AI 维度打分（键为字符串化批次序号）"
    )
    human_dimensions: dict[str, ItemDimensionScoreView] = Field(
        description="人工维度打分（键为字符串化批次序号）"
    )
    ai_pairwise: list[ItemPairwiseScoreView] = Field(description="AI 两两对比结果列表")
    human_pairwise: list[ItemPairwiseScoreView] = Field(
        description="人工两两对比结果列表"
    )
    reviewed: bool = Field(default=False, description="是否已人工复查")
    adopted_seq: int | None = Field(
        default=None, description="人工采用的候选批次序号；未指定为 null"
    )
    note: str = Field(default="", description="人工复查备注")
    low_score: bool = Field(default=False, description="是否触发低分线或未通过是非维度")


class ItemReviewRequest(BaseModel):
    """PUT /api/workdirs/{wid}/eval/reviews 的请求体：更新单条素材复查状态、采用版本与备注。"""

    model_config = ConfigDict(extra="forbid")

    item: str = Field(description="素材主干名")
    reviewed: bool | None = Field(
        default=None, description="是否标记已复查；省略保持不变"
    )
    adopted_seq: int | None = Field(
        default=None, ge=1, description="采用的候选批次序号；省略保持不变"
    )
    clear_adopted: bool = Field(
        default=False, description="True 时清除已采用批次（优先级高于 adopted_seq）"
    )
    note: str | None = Field(default=None, description="复查备注；省略保持不变")


class ItemReviewView(BaseModel):
    """单条素材的复查持久化记录。"""

    item: str = Field(description="素材主干名")
    reviewed: bool = Field(description="是否已复查")
    adopted_seq: int | None = Field(default=None, description="采用的候选批次序号")
    note: str = Field(default="", description="复查备注")
    updated_at: str = Field(description="最后更新时刻（UTC ISO 8601）")


class EvalSummaryView(BaseModel):
    """工作目录的实时评测汇总（零快照）。"""

    config: EvalConfigPayload = Field(description="当前评测配置")
    run: EvalRunStatusView = Field(description="当前运行状态")
    candidate_summaries: list[CandidateSummaryView] = Field(
        description="按候选批次聚合的实时指标"
    )
    items: list[EvalItemSummaryView] = Field(description="逐条素材明细")
    reviewed_count: int = Field(default=0, description="已复查素材条数")
    low_score_count: int = Field(default=0, description="低分素材条数")
    pending_review_count: int = Field(default=0, description="低分且未复查素材条数")
    adopted_count: int = Field(default=0, description="已指定采用版本的素材条数")


class EvalClearResultView(BaseModel):
    """DELETE /api/workdirs/{wid}/eval/results 的响应。"""

    source: Literal["ai", "human", "all"] = Field(description="清空范围")
    removed: int = Field(description="实际移除的记录条数")
