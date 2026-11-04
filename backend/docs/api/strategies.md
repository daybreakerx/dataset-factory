# 13. 策略库

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 13.1 列出全部库策略

### 13.1.1 基本信息

请求路径：`/api/strategies`

请求方式：`GET`

接口描述：列出全部库策略（按显示名排序），健康度现查。

### 13.1.2 请求参数

无

### 13.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 库策略条目——列表 / 详情 / 创建 / 更新的响应体。 available = 引用健康度（现查）：任一引用（端点配置 / 提示词 / Skill）已不存在 则为 False，missing_refs 给出缺失清单（界面置灰、禁止应用、走重新指定）。 引用一律存各资产的稳定 ID（2026-09-23 ID 化；显示名由前端从各资产列表现查）， 同时携带保存时刻的引用名快照——缺失位的兜底展示（资产已删时名字无处现查） |
| \|- available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| \|- body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| \|- created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| \|- damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| \|- description | string | 必须 | 说明文字 |
| \|- endpoint_id | string | 必须 | 端点配置 ID 引用 |
| \|- endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| \|- id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| \|- missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| \|- name | string | 必须 | 显示名（可改、允许重名） |
| \|- prompt_id | string | 必须 | 基础提示词 ID 引用 |
| \|- prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| \|- skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| \|- skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| \|- updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
[
  {
    "available": false,
    "body_chars": 0,
    "created_at": "string",
    "damaged": false,
    "description": "string",
    "endpoint_id": "string",
    "endpoint_name": "",
    "id": "string",
    "missing_refs": [
      "string"
    ],
    "name": "string",
    "prompt_id": "string",
    "prompt_name": "",
    "skill_ids": [
      "string"
    ],
    "skill_names": [
      "string"
    ],
    "updated_at": "string"
  }
]
```

## 13.2 新建库策略

### 13.2.1 基本信息

请求路径：`/api/strategies`

请求方式：`POST`

接口描述：新建库策略（引用必须现存在）。

### 13.2.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| description | string | 非必须 | 说明文字；默认："" |
| endpoint_id | string | 必须 | 端点配置 ID（必须已存在） |
| name | string | 必须 | 显示名（非空） |
| prompt_id | string | 必须 | 基础提示词 ID（必须已存在） |
| skill_ids | string[] | 非必须 | 启用 Skill ID 清单（必须已存在） |

**请求体样例**

```json
{
  "description": "",
  "endpoint_id": "string",
  "name": "string",
  "prompt_id": "string",
  "skill_ids": [
    "string"
  ]
}
```

### 13.2.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| description | string | 必须 | 说明文字 |
| endpoint_id | string | 必须 | 端点配置 ID 引用 |
| endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| name | string | 必须 | 显示名（可改、允许重名） |
| prompt_id | string | 必须 | 基础提示词 ID 引用 |
| prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
{
  "available": false,
  "body_chars": 0,
  "created_at": "string",
  "damaged": false,
  "description": "string",
  "endpoint_id": "string",
  "endpoint_name": "",
  "id": "string",
  "missing_refs": [
    "string"
  ],
  "name": "string",
  "prompt_id": "string",
  "prompt_name": "",
  "skill_ids": [
    "string"
  ],
  "skill_names": [
    "string"
  ],
  "updated_at": "string"
}
```

**其他响应**

- `400`：名字为空 / 引用不存在（strategy-name-invalid / strategy-refs-invalid）
- `422`：请求参数校验失败

## 13.3 删除库策略

### 13.3.1 基本信息

请求路径：`/api/strategies/{strategy_id}`

请求方式：`DELETE`

接口描述：删除库策略（已应用的批次不受影响——copy-on-apply 持有内容副本）。

级联删除（会话归属 v3 用户定夺）：该策略名下的会话一并删除（滚动保留后至多一份
+ 可能的失败半截会话）——用户明确不要孤儿会话。删除前检查该策略调试对话里正在
生成回复的轮次，有则 409 拒绝整次删除（策略与会话同进退，不删一半）。

### 13.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

### 13.3.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：库策略不存在（problem+json: strategy-not-found）
- `409`：策略的调试对话正在生成回复（problem+json: strategy-session-busy）
- `422`：请求参数校验失败

## 13.4 按 ID 查库策略

### 13.4.1 基本信息

请求路径：`/api/strategies/{strategy_id}`

请求方式：`GET`

接口描述：按 ID 查库策略。

### 13.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

### 13.4.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| description | string | 必须 | 说明文字 |
| endpoint_id | string | 必须 | 端点配置 ID 引用 |
| endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| name | string | 必须 | 显示名（可改、允许重名） |
| prompt_id | string | 必须 | 基础提示词 ID 引用 |
| prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
{
  "available": false,
  "body_chars": 0,
  "created_at": "string",
  "damaged": false,
  "description": "string",
  "endpoint_id": "string",
  "endpoint_name": "",
  "id": "string",
  "missing_refs": [
    "string"
  ],
  "name": "string",
  "prompt_id": "string",
  "prompt_name": "",
  "skill_ids": [
    "string"
  ],
  "skill_names": [
    "string"
  ],
  "updated_at": "string"
}
```

**其他响应**

- `404`：库策略不存在（problem+json: strategy-not-found）
- `422`：请求参数校验失败

## 13.5 整条更新库策略

### 13.5.1 基本信息

请求路径：`/api/strategies/{strategy_id}`

请求方式：`PUT`

接口描述：整条更新库策略（策略页「保存」的落点；组合整体替换）。

### 13.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| description | string | 非必须 | 说明文字；默认："" |
| endpoint_id | string | 必须 | 端点配置 ID（必须已存在） |
| name | string | 必须 | 显示名（非空） |
| prompt_id | string | 必须 | 基础提示词 ID（必须已存在） |
| skill_ids | string[] | 非必须 | 启用 Skill ID 清单（必须已存在） |

**请求体样例**

```json
{
  "description": "",
  "endpoint_id": "string",
  "name": "string",
  "prompt_id": "string",
  "skill_ids": [
    "string"
  ]
}
```

### 13.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| description | string | 必须 | 说明文字 |
| endpoint_id | string | 必须 | 端点配置 ID 引用 |
| endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| name | string | 必须 | 显示名（可改、允许重名） |
| prompt_id | string | 必须 | 基础提示词 ID 引用 |
| prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
{
  "available": false,
  "body_chars": 0,
  "created_at": "string",
  "damaged": false,
  "description": "string",
  "endpoint_id": "string",
  "endpoint_name": "",
  "id": "string",
  "missing_refs": [
    "string"
  ],
  "name": "string",
  "prompt_id": "string",
  "prompt_name": "",
  "skill_ids": [
    "string"
  ],
  "skill_names": [
    "string"
  ],
  "updated_at": "string"
}
```

**其他响应**

- `400`：名字为空 / 引用不存在（strategy-name-invalid / strategy-refs-invalid）
- `404`：库策略不存在（problem+json: strategy-not-found）
- `422`：请求参数校验失败

## 13.6 复制一份

### 13.6.1 基本信息

请求路径：`/api/strategies/{strategy_id}/copy`

请求方式：`POST`

接口描述：复制一份（派生变体：新 ID、内容原样）。

### 13.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

### 13.6.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| description | string | 必须 | 说明文字 |
| endpoint_id | string | 必须 | 端点配置 ID 引用 |
| endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| name | string | 必须 | 显示名（可改、允许重名） |
| prompt_id | string | 必须 | 基础提示词 ID 引用 |
| prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
{
  "available": false,
  "body_chars": 0,
  "created_at": "string",
  "damaged": false,
  "description": "string",
  "endpoint_id": "string",
  "endpoint_name": "",
  "id": "string",
  "missing_refs": [
    "string"
  ],
  "name": "string",
  "prompt_id": "string",
  "prompt_name": "",
  "skill_ids": [
    "string"
  ],
  "skill_names": [
    "string"
  ],
  "updated_at": "string"
}
```

**其他响应**

- `404`：库策略不存在（problem+json: strategy-not-found）
- `422`：请求参数校验失败

## 13.7 重新指定缺失引用

### 13.7.1 基本信息

请求路径：`/api/strategies/{strategy_id}/rebind`

请求方式：`POST`

接口描述：重新指定缺失引用（只更新提供的引用位，其余保持不变）。

### 13.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| endpoint_id | string | 非必须 | 可空 |
| prompt_id | string | 非必须 | 可空 |
| skill_ids | string[] | 非必须 | 可空 |

**请求体样例**

```json
{
  "endpoint_id": "string",
  "prompt_id": "string",
  "skill_ids": [
    "string"
  ]
}
```

### 13.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| available | boolean | 必须 | 引用健康度：全部引用现存在才可用 |
| body_chars | integer | 必须 | 注入正文字符数（基础提示词正文 + 引用的启用 Skill 注入全文；引用缺失或停用按 0 计），供列表展示字数 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| damaged | boolean | 非必须 | 库策略文件损坏标记：True = 条目由损坏文件降级而来，仅 id / name（文件名去 .json）有意义，available 恒 False、引用与字数无意义；默认：false |
| description | string | 必须 | 说明文字 |
| endpoint_id | string | 必须 | 端点配置 ID 引用 |
| endpoint_name | string | 非必须 | 引用名快照：保存时刻的端点显示名（引用缺失时兜底展示；健康时以现查为准，旧文件为空串）；默认："" |
| id | string | 必须 | 库策略 ID（内部稳定标识，改名不变） |
| missing_refs | string[] | 必须 | 缺失引用的可读描述（健康时为空） |
| name | string | 必须 | 显示名（可改、允许重名） |
| prompt_id | string | 必须 | 基础提示词 ID 引用 |
| prompt_name | string | 非必须 | 引用名快照：保存时刻的基础提示词显示名（同上）；默认："" |
| skill_ids | string[] | 必须 | 启用 Skill ID 引用清单（有序） |
| skill_names | string[] | 非必须 | 引用名快照：保存时刻的各 Skill 显示名（与 skill_ids 同序；同上） |
| updated_at | string | 必须 | 最近更新时刻（UTC ISO 8601） |

**响应数据样例**

```json
{
  "available": false,
  "body_chars": 0,
  "created_at": "string",
  "damaged": false,
  "description": "string",
  "endpoint_id": "string",
  "endpoint_name": "",
  "id": "string",
  "missing_refs": [
    "string"
  ],
  "name": "string",
  "prompt_id": "string",
  "prompt_name": "",
  "skill_ids": [
    "string"
  ],
  "skill_names": [
    "string"
  ],
  "updated_at": "string"
}
```

**其他响应**

- `400`：新引用不存在（problem+json: strategy-refs-invalid）
- `404`：库策略不存在（problem+json: strategy-not-found）
- `422`：请求参数校验失败

## 13.8 列出应用了该库策略的批次

### 13.8.1 基本信息

请求路径：`/api/strategies/{strategy_id}/references`

请求方式：`GET`

接口描述：列出应用了该库策略的批次（copy-on-apply 出身记录，跨全部工作目录）。

### 13.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| strategy_id | string | 必须 | — |

### 13.8.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | GET /api/strategies/{id}/references 的单条引用：应用了该库策略的一个批次。 copy-on-apply 的出身记录——批次持有创建时刻的副本，库的后续改动不影响它们； 本清单只作「已被 N 个批次应用」的提示，不参与任何运行判定 |
| \|- batch_name | string | 必须 | 批次显示名 |
| \|- seq | integer | 必须 | 批次序号 |
| \|- workdir_id | string | 必须 | 工作目录标识 |
| \|- workdir_title | string | 必须 | 工作目录显示名 |

**响应数据样例**

```json
[
  {
    "batch_name": "string",
    "seq": 0,
    "workdir_id": "string",
    "workdir_title": "string"
  }
]
```

**其他响应**

- `404`：库策略不存在（problem+json: strategy-not-found）
- `422`：请求参数校验失败
