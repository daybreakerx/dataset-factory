# 10. 打标与会话

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 10.1 跑一轮打标

### 10.1.1 基本信息

请求路径：`/api/label`

请求方式：`POST`

接口描述：跑一轮打标（带 session_id 即续接迭代改写；端点由请求显式携带）。

### 10.1.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| endpoint_id | string | 必须 | 本轮使用的端点配置 ID（请求显式携带端点——ADR 2026-09-30「全局当前使用退役」；缺失由请求校验直接判 422） |
| image_base64 | string | 非必须 | 可空 |
| image_name | string | 非必须 | 图片原始文件名；默认："image.png" |
| instruction | string | 非必须 | 打标指令（纯图轮可空）；默认："" |
| prompt_id | string | 非必须 | 可空 |
| session_id | string | 非必须 | 可空 |
| skill_ids | string[] | 非必须 | 可空 |
| strategy_id | string | 非必须 | 可空 |
| video_base64 | string | 非必须 | 可空 |
| video_fps | number | 非必须 | 视频抽帧 fps（整数值，1–10；端点对浮点 fps 判非法，整性在模型校验器兜底）；默认：2.0 |
| video_max_frames | integer | 非必须 | 视频抽帧帧数上限；默认：16 |
| video_name | string | 非必须 | 视频原始文件名；默认："video.mp4" |

**请求体样例**

```json
{
  "endpoint_id": "string",
  "image_base64": "string",
  "image_name": "image.png",
  "instruction": "",
  "prompt_id": "string",
  "session_id": "string",
  "skill_ids": [
    "string"
  ],
  "strategy_id": "string",
  "video_base64": "string",
  "video_fps": 2.0,
  "video_max_frames": 16,
  "video_name": "video.mp4"
}
```

### 10.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| caption | string | 必须 | — |
| session_id | string | 必须 | — |

**响应数据样例**

```json
{
  "caption": "string",
  "session_id": "string"
}
```

**其他响应**

- `400`：输入不合法（图片 / 视频不合法或互斥、提示词未选、空轮、端点配置缺失）
- `404`：会话 / 提示词 / 端点配置不存在
- `422`：请求参数校验失败
- `500`：会话落盘等内部错误
- `502`：模型端点调用失败

## 10.2 流式打标

### 10.2.1 基本信息

请求路径：`/api/label/stream`

请求方式：`POST`

接口描述：流式打标（SSE）：事件 = start → delta(kind=reasoning|content)… → done；失败发 error。

### 10.2.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| endpoint_id | string | 必须 | 本轮使用的端点配置 ID（请求显式携带端点——ADR 2026-09-30「全局当前使用退役」；缺失由请求校验直接判 422） |
| image_base64 | string | 非必须 | 可空 |
| image_name | string | 非必须 | 图片原始文件名；默认："image.png" |
| instruction | string | 非必须 | 打标指令（纯图轮可空）；默认："" |
| prompt_id | string | 非必须 | 可空 |
| session_id | string | 非必须 | 可空 |
| skill_ids | string[] | 非必须 | 可空 |
| strategy_id | string | 非必须 | 可空 |
| video_base64 | string | 非必须 | 可空 |
| video_fps | number | 非必须 | 视频抽帧 fps（整数值，1–10；端点对浮点 fps 判非法，整性在模型校验器兜底）；默认：2.0 |
| video_max_frames | integer | 非必须 | 视频抽帧帧数上限；默认：16 |
| video_name | string | 非必须 | 视频原始文件名；默认："video.mp4" |

**请求体样例**

```json
{
  "endpoint_id": "string",
  "image_base64": "string",
  "image_name": "image.png",
  "instruction": "",
  "prompt_id": "string",
  "session_id": "string",
  "skill_ids": [
    "string"
  ],
  "strategy_id": "string",
  "video_base64": "string",
  "video_fps": 2.0,
  "video_max_frames": 16,
  "video_name": "video.mp4"
}
```

### 10.2.3 响应数据

响应状态：`200`

**响应格式**：`text/event-stream`（SSE；契约以 `application/json` 占位声明）

流式响应（SSE），数据按事件流持续返回。

**其他响应**

- `400`：输入不合法（同 /api/label；预备段失败走正常状态码，流中失败发 error 事件）
- `404`：会话 / 提示词 / 端点配置不存在
- `422`：请求参数校验失败

## 10.3 最新会话快照

### 10.3.1 基本信息

请求路径：`/api/sessions/latest`

请求方式：`GET`

接口描述：最新会话快照（重启恢复入口）；一个会话都没有时 404。

带 ``strategy_id`` 查询时按归属桶取最新（会话归属 v3：每策略各自的最近会话），
该桶为空同样 404；不带时为全局最新（存量认领垫层用）。

### 10.3.2 请求参数

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 非必须 | — |

### 10.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| messages | object[] | 必须 | — |
| \|- attachment | string | 必须 | 可空 |
| \|- elapsed_ms | integer | 非必须 | 可空 |
| \|- partial | boolean | 非必须 | True = 断流 / 报错时落盘的半截回复（界面标注「未完成」）；默认：false |
| \|- partial_reason | string | 非必须 | 可空 |
| \|- reasoning | string | 非必须 | 可空 |
| \|- reasoning_ms | integer | 非必须 | 可空 |
| \|- role | string | 必须 | — |
| \|- text | string | 必须 | — |
| \|- ts | string | 非必须 | 可空 |
| session_id | string | 必须 | — |
| settings | object | 必须 | 会话当前设置（引用存各资产的稳定 ID） |
| \|- prompt_id | string | 必须 | 可空 |
| \|- skill_ids | string[] | 必须 | — |
| strategy_id | string | 非必须 | 可空 |

**响应数据样例**

```json
{
  "messages": [
    {
      "attachment": "string",
      "elapsed_ms": 0,
      "partial": false,
      "partial_reason": "string",
      "reasoning": "string",
      "reasoning_ms": 0,
      "role": "string",
      "text": "string",
      "ts": "string"
    }
  ],
  "session_id": "string",
  "settings": {
    "prompt_id": "string",
    "skill_ids": [
      "string"
    ]
  },
  "strategy_id": "string"
}
```

**其他响应**

- `404`：还没有任何会话
- `422`：请求参数校验失败

## 10.4 删除一个会话

### 10.4.1 基本信息

请求路径：`/api/sessions/{session_id}`

请求方式：`DELETE`

接口描述：删除一个会话（事件流 + 附件 + 归属；有轮次在写时拒绝）。

### 10.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| session_id | string | 必须 | — |

### 10.4.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：会话不存在
- `409`：会话有进行中的打标轮次
- `422`：请求参数校验失败

## 10.5 某会话快照

### 10.5.1 基本信息

请求路径：`/api/sessions/{session_id}`

请求方式：`GET`

接口描述：某会话快照（设置 + 对话历史 + 归属）。

### 10.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| session_id | string | 必须 | — |

### 10.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| messages | object[] | 必须 | — |
| \|- attachment | string | 必须 | 可空 |
| \|- elapsed_ms | integer | 非必须 | 可空 |
| \|- partial | boolean | 非必须 | True = 断流 / 报错时落盘的半截回复（界面标注「未完成」）；默认：false |
| \|- partial_reason | string | 非必须 | 可空 |
| \|- reasoning | string | 非必须 | 可空 |
| \|- reasoning_ms | integer | 非必须 | 可空 |
| \|- role | string | 必须 | — |
| \|- text | string | 必须 | — |
| \|- ts | string | 非必须 | 可空 |
| session_id | string | 必须 | — |
| settings | object | 必须 | 会话当前设置（引用存各资产的稳定 ID） |
| \|- prompt_id | string | 必须 | 可空 |
| \|- skill_ids | string[] | 必须 | — |
| strategy_id | string | 非必须 | 可空 |

**响应数据样例**

```json
{
  "messages": [
    {
      "attachment": "string",
      "elapsed_ms": 0,
      "partial": false,
      "partial_reason": "string",
      "reasoning": "string",
      "reasoning_ms": 0,
      "role": "string",
      "text": "string",
      "ts": "string"
    }
  ],
  "session_id": "string",
  "settings": {
    "prompt_id": "string",
    "skill_ids": [
      "string"
    ]
  },
  "strategy_id": "string"
}
```

**其他响应**

- `404`：会话不存在
- `422`：请求参数校验失败

## 10.6 取会话附件的文件字节

### 10.6.1 基本信息

请求路径：`/api/sessions/{session_id}/attachments/{name}`

请求方式：`GET`

接口描述：取会话附件的文件字节（B5，2026-09-21 审计）：历史缩略图不再依赖内存 dataURL。

安全口径与素材域的 /asset 同源：附件名经 sessions 域的单段安全名校验（路径穿越
与非法字符在数据域拦下），只读、越界即 404。

Content-Type 显式按扩展名给：``FileResponse`` 缺省靠 mimetypes 猜，
猜不中的扩展名回落 octet-stream 会令 ``<video>``（历史封面 / 大图预览）拒播；
映射与素材域 /asset 同一份（MIME 单一事实源在 llm.messages）。

### 10.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| session_id | string | 必须 | — |
| name | string | 必须 | — |

### 10.6.3 响应数据

响应状态：`200`

无响应体。

**其他响应**

- `400`：附件名非法
- `404`：会话或附件不存在
- `422`：请求参数校验失败

## 10.7 改挂会话归属

### 10.7.1 基本信息

请求路径：`/api/sessions/{session_id}/strategy`

请求方式：`POST`

接口描述：改挂会话归属（v3）：保存新策略时把当前草稿会话从 ``__new__`` 挂到新 id。

### 10.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| session_id | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | 新归属（策略 id） |

**请求体样例**

```json
{
  "strategy_id": "string"
}
```

### 10.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| messages | object[] | 必须 | — |
| \|- attachment | string | 必须 | 可空 |
| \|- elapsed_ms | integer | 非必须 | 可空 |
| \|- partial | boolean | 非必须 | True = 断流 / 报错时落盘的半截回复（界面标注「未完成」）；默认：false |
| \|- partial_reason | string | 非必须 | 可空 |
| \|- reasoning | string | 非必须 | 可空 |
| \|- reasoning_ms | integer | 非必须 | 可空 |
| \|- role | string | 必须 | — |
| \|- text | string | 必须 | — |
| \|- ts | string | 非必须 | 可空 |
| session_id | string | 必须 | — |
| settings | object | 必须 | 会话当前设置（引用存各资产的稳定 ID） |
| \|- prompt_id | string | 必须 | 可空 |
| \|- skill_ids | string[] | 必须 | — |
| strategy_id | string | 非必须 | 可空 |

**响应数据样例**

```json
{
  "messages": [
    {
      "attachment": "string",
      "elapsed_ms": 0,
      "partial": false,
      "partial_reason": "string",
      "reasoning": "string",
      "reasoning_ms": 0,
      "role": "string",
      "text": "string",
      "ts": "string"
    }
  ],
  "session_id": "string",
  "settings": {
    "prompt_id": "string",
    "skill_ids": [
      "string"
    ]
  },
  "strategy_id": "string"
}
```

**其他响应**

- `400`：strategy_id 非法
- `404`：会话不存在
- `422`：请求参数校验失败
