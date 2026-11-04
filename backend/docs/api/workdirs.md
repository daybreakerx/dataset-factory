# 4. 工作目录

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 4.1 列出全部登记的工作目录

### 4.1.1 基本信息

请求路径：`/api/workdirs`

请求方式：`GET`

接口描述：列出全部登记的工作目录，按最后使用时间倒序（最近在前）。

### 4.1.2 请求参数

无

### 4.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 工作目录注册表条目——GET /api/workdirs 列表与详情的响应体 |
| \|- id | string | 必须 | wid 短 ID（注册表主键，迁移后不变） |
| \|- last_used_at | number | 必须 | 最后使用时刻（Unix 秒，UTC） |
| \|- path | string | 必须 | 工作目录的规范绝对路径 |
| \|- title | string | 必须 | 显示名（默认 = 目录名，可改、允许重名） |

**响应数据样例**

```json
[
  {
    "id": "string",
    "last_used_at": 0,
    "path": "string",
    "title": "string"
  }
]
```

## 4.2 登记工作目录并受理初始导入

### 4.2.1 基本信息

请求路径：`/api/workdirs`

请求方式：`POST`

接口描述：登记工作目录并受理初始导入（长任务，202 + task_id + Retry-After）。

校验在登记之前完成（失败的请求不在注册表留痕）；注册表登记同步完成
（wid 立即可用、幂等——同 realpath 只更新已有条目），扫描与复制走任务。

### 4.2.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | 工作目录绝对路径（服务端本地） |
| source | string | 非必须 | 可空 |
| title | string | 非必须 | 显示名；缺省 = 目录名；默认："" |

**请求体样例**

```json
{
  "path": "string",
  "source": "string",
  "title": ""
}
```

### 4.2.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 导入任务句柄（GET /api/tasks/{id} 轮询） |
| workdir | object | 必须 | 工作目录注册表条目——GET /api/workdirs 列表与详情的响应体 |
| \|- id | string | 必须 | wid 短 ID（注册表主键，迁移后不变） |
| \|- last_used_at | number | 必须 | 最后使用时刻（Unix 秒，UTC） |
| \|- path | string | 必须 | 工作目录的规范绝对路径 |
| \|- title | string | 必须 | 显示名（默认 = 目录名，可改、允许重名） |

**响应数据样例**

```json
{
  "task_id": "string",
  "workdir": {
    "id": "string",
    "last_used_at": 0,
    "path": "string",
    "title": "string"
  }
}
```

**其他响应**

- `400`：工作目录或来源目录路径不合法（problem+json: workdir-path-invalid）
- `422`：来源目录与工作目录相同或互为嵌套（problem+json: import-source-conflict）

## 4.3 确认路径后删除整个目录

### 4.3.1 基本信息

请求路径：`/api/workdirs/{wid}`

请求方式：`DELETE`

接口描述：确认路径后删除整个目录，失败返回残留位置并保留登记。

### 4.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| confirmed_path | string | 必须 | — |

**请求体样例**

```json
{
  "confirmed_path": "string"
}
```

### 4.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| deleted | boolean | 必须 | — |
| remaining_path | string | 必须 | 可空 |

**响应数据样例**

```json
{
  "deleted": false,
  "remaining_path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.4 按 wid 查注册表条目

### 4.4.1 基本信息

请求路径：`/api/workdirs/{wid}`

请求方式：`GET`

接口描述：按 wid 查注册表条目。

### 4.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.4.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | wid 短 ID（注册表主键，迁移后不变） |
| last_used_at | number | 必须 | 最后使用时刻（Unix 秒，UTC） |
| path | string | 必须 | 工作目录的规范绝对路径 |
| title | string | 必须 | 显示名（默认 = 目录名，可改、允许重名） |

**响应数据样例**

```json
{
  "id": "string",
  "last_used_at": 0,
  "path": "string",
  "title": "string"
}
```

**其他响应**

- `404`：wid 不在注册表（problem+json: workdir-not-found）
- `422`：请求参数校验失败

## 4.5 受理无效文件清理

### 4.5.1 基本信息

请求路径：`/api/workdirs/{wid}/cleanup`

请求方式：`POST`

接口描述：受理无效文件清理：搬完一件报一格进度，界面轮询到终态即自动关窗（稿条⑫）。

占用与过期选择在受理层就挡下（409／400，界面当场红字），任务体里再持锁复核一遍——
分层口径同「要求目标为空」（弹窗拦在前、受理校验作双保险）。

### 4.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| names | string[] | 必须 | — |

**请求体样例**

```json
{
  "names": [
    "string"
  ]
}
```

### 4.5.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 清理任务句柄（GET /api/tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.6 列出无效文件三类

### 4.6.1 基本信息

请求路径：`/api/workdirs/{wid}/cleanup-preview`

请求方式：`GET`

接口描述：列出无效文件三类（无配对产物／不支持／超限），不执行清理。

### 4.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.6.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| oversize | object[] | 必须 | — |
| \|- batch | integer | 非必须 | 可空 |
| \|- name | string | 必须 | — |
| \|- reason | string | 必须 | — |
| \|- size | integer | 必须 | — |
| products | object[] | 必须 | — |
| \|- batch | integer | 非必须 | 可空 |
| \|- name | string | 必须 | — |
| \|- reason | string | 必须 | — |
| \|- size | integer | 必须 | — |
| total_bytes | integer | 必须 | — |
| unsupported | object[] | 必须 | — |
| \|- batch | integer | 非必须 | 可空 |
| \|- name | string | 必须 | — |
| \|- reason | string | 必须 | — |
| \|- size | integer | 必须 | — |

**响应数据样例**

```json
{
  "oversize": [
    {
      "batch": 0,
      "name": "string",
      "reason": "string",
      "size": 0
    }
  ],
  "products": [
    {
      "batch": 0,
      "name": "string",
      "reason": "string",
      "size": 0
    }
  ],
  "total_bytes": 0,
  "unsupported": [
    {
      "batch": 0,
      "name": "string",
      "reason": "string",
      "size": 0
    }
  ]
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `422`：请求参数校验失败

## 4.7 确认后清理所选运行记录

### 4.7.1 基本信息

请求路径：`/api/workdirs/{wid}/cleanup-runs`

请求方式：`POST`

接口描述：确认后清理所选运行记录，素材、产物与快照不受影响。

### 4.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| names | string[] | 必须 | — |

**请求体样例**

```json
{
  "names": [
    "string"
  ]
}
```

### 4.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| count | integer | 必须 | — |
| recovery_path | string | 必须 | 可空 |

**响应数据样例**

```json
{
  "count": 0,
  "recovery_path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.8 清理运行记录前列出每份名称、体积和时间

### 4.8.1 基本信息

请求路径：`/api/workdirs/{wid}/cleanup-runs-preview`

请求方式：`GET`

接口描述：清理运行记录前列出每份名称、体积和时间。

### 4.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.8.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 一份运行记录目录的清理预览，不依赖记录内容能否解析 |
| \|- modified_at | number | 必须 | — |
| \|- name | string | 必须 | — |
| \|- size | integer | 必须 | — |

**响应数据样例**

```json
[
  {
    "modified_at": 0,
    "name": "string",
    "size": 0
  }
]
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `422`：请求参数校验失败

## 4.9 删除前展示实际文件范围与原始素材警告

### 4.9.1 基本信息

请求路径：`/api/workdirs/{wid}/delete-preview`

请求方式：`GET`

接口描述：删除前展示实际文件范围与原始素材警告。

### 4.9.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.9.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| confirmation | string | 必须 | — |
| file_count | integer | 必须 | — |
| original_materials | boolean | 必须 | — |
| path | string | 必须 | — |
| total_bytes | integer | 必须 | — |

**响应数据样例**

```json
{
  "confirmation": "string",
  "file_count": 0,
  "original_materials": false,
  "path": "string",
  "total_bytes": 0
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.10 导入素材弹窗「复制导入」的扫描

### 4.10.1 基本信息

请求路径：`/api/workdirs/{wid}/import-preview`

请求方式：`GET`

接口描述：导入素材弹窗「复制导入」的扫描：列出这次将导入哪些文件，不复制、不落状态。

来源不可用或与工作目录同源／嵌套时给后端真话（400／422），界面把那句原样显示。

### 4.10.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| source | string | 必须 | — |

### 4.10.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| files | object[] | 必须 | — |
| \|- name | string | 必须 | 文件名（工作目录内的平铺名） |
| \|- size | integer | 必须 | 来源侧字节数 |

**响应数据样例**

```json
{
  "files": [
    {
      "name": "string",
      "size": 0
    }
  ]
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `422`：请求参数校验失败

## 4.11 导入历史

### 4.11.1 基本信息

请求路径：`/api/workdirs/{wid}/imports`

请求方式：`GET`

接口描述：导入历史（追加序 = 时间正序）——素材出身回看的数据源。

### 4.11.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.11.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 一条导入记录（``.dsf/imports.jsonl`` 一行）——素材出身的载体。 素材的出身 = 包含它的最近一次导入记录；同一素材多次导入取最近一次。 就地采用的来源路径 = 工作目录自身 |
| \|- files | object[] | 必须 | 本次登记的文件清单 |
| \|- \|- name | string | 必须 | 文件名（工作目录内的平铺文件名） |
| \|- \|- sha256 | string | 必须 | 导入时内容哈希（SHA-256 十六进制） |
| \|- imported_at | string | 必须 | 导入时刻（UTC ISO 8601） |
| \|- kind | string | 非必须 | 普通追加导入，或重建当前登记集合的快照；可选值：import、rebuild；默认："import" |
| \|- source | string | 必须 | 来源目录路径（就地采用 = 工作目录自身） |

**响应数据样例**

```json
[
  {
    "files": [
      {
        "name": "string",
        "sha256": "string"
      }
    ],
    "imported_at": "string",
    "kind": "import",
    "source": "string"
  }
]
```

**其他响应**

- `404`：wid 不在注册表（problem+json: workdir-not-found）
- `422`：请求参数校验失败

## 4.12 补充导入

### 4.12.1 基本信息

请求路径：`/api/workdirs/{wid}/imports`

请求方式：`POST`

接口描述：补充导入（长任务，202 + task_id + Retry-After）。

重新导入缺失素材也走本端点：来源指向原始目录，已登记的同名同容文件
幂等跳过并重登记，缺失的补回。

### 4.12.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| force_names | string[] | 非必须 | 异名同容时仍按新名强制导入的源文件名清单；缺省 = 全部默认跳过 |
| names | string[] | 非必须 | 可空 |
| source | string | 非必须 | 可空 |

**请求体样例**

```json
{
  "force_names": [
    "string"
  ],
  "names": [
    "string"
  ],
  "source": "string"
}
```

### 4.12.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 导入任务句柄（GET /api/tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `400`：来源目录路径不合法（problem+json: workdir-path-invalid）
- `404`：wid 不在注册表（problem+json: workdir-not-found）
- `422`：来源目录与工作目录相同或互为嵌套（problem+json: import-source-conflict）

## 4.13 重建导入记录

### 4.13.1 基本信息

请求路径：`/api/workdirs/{wid}/imports/rebuild`

请求方式：`POST`

接口描述：重建导入记录（长任务）：扫现状、来源记空；旧记录保留（append-only）。

### 4.13.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.13.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 导入任务句柄（GET /api/tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `404`：资源不存在
- `422`：请求参数校验失败

## 4.14 根据导入记录恢复缺失素材

### 4.14.1 基本信息

请求路径：`/api/workdirs/{wid}/imports/reimport`

请求方式：`POST`

接口描述：根据导入记录恢复缺失素材，来源失效逐条返回，不带入额外文件。

### 4.14.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| force_names | string[] | 非必须 | 异名同容时仍按新名恢复的文件名清单 |
| names | string[] | 非必须 | 可空 |

**请求体样例**

```json
{
  "force_names": [
    "string"
  ],
  "names": [
    "string"
  ]
}
```

### 4.14.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 导入任务句柄（GET /api/tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.15 校验全部活跃批次

### 4.15.1 基本信息

请求路径：`/api/workdirs/{wid}/integrity/scan`

请求方式：`POST`

接口描述：校验全部活跃批次，或通过 batch=sN 校验指定活跃批次；不写业务状态。

### 4.15.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 非必须 | — |

### 4.15.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batches | object[] | 必须 | — |
| \|- batch | string | 必须 | — |
| \|- items | object[] | 必须 | — |
| \|- \|- current_hash | string | 必须 | 可空 |
| \|- \|- detail | string | 必须 | — |
| \|- \|- item | string | 必须 | — |
| \|- \|- labeling_hash | string | 必须 | 可空 |
| \|- \|- name | string | 必须 | — |
| \|- \|- status | string | 必须 | 可选值：valid、changed、unknown、missing、unreadable |
| checked_at | string | 必须 | — |
| imports_available | boolean | 必须 | — |

**响应数据样例**

```json
{
  "batches": [
    {
      "batch": "string",
      "items": [
        {
          "current_hash": "string",
          "detail": "string",
          "item": "string",
          "labeling_hash": "string",
          "name": "string",
          "status": "valid"
        }
      ]
    }
  ],
  "checked_at": "string",
  "imports_available": false
}
```

**其他响应**

- `404`：资源不存在
- `422`：请求参数校验失败

## 4.16 素材原件

### 4.16.1 基本信息

请求路径：`/api/workdirs/{wid}/items/{item}/asset`

请求方式：`GET`

接口描述：素材原件（只读预览）。

三重校验分工：``WorkdirRegistry.get`` 管「wid 注册表存活」，``resolve_asset``
管后两重——「在册」（没登记的文件不属于任何批次，预览端点不为它服务）与
「realpath confine」（工作目录里的符号链接指向外部时拒绝，只读端点也不能
变成读任意文件的通道）。

交给 FileResponse 而不是自己读字节：它原生支持 Range（206 单段 / 多段、
416 越界）与 ETag / Last-Modified，视频拖动进度条全靠这个；自己读整份字节
会把 100 MB 的视频整个塞进内存，还得手写一遍分段逻辑。不设
``content-disposition``——界面要在 ``<img>`` / ``<video>`` 里内联渲染，
attachment 会让浏览器变成下载。

### 4.16.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| item | string | 必须 | — |

### 4.16.3 响应数据

响应状态：`200`

说明：素材原件（Content-Type 按扩展名；带 accept-ranges: bytes，支持 Range 请求，视频可拖动进度条）

**响应格式**：`application/octet-stream`

二进制内容。

**其他响应**

- `400`：条目名不合法，或解析后越出工作目录（asset-path-invalid）
- `404`：wid 不在注册表，或素材缺失 / 未登记在册（workdir-not-found / asset-not-found）
- `422`：请求参数校验失败

## 4.17 受理工作目录迁移

### 4.17.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate`

请求方式：`POST`

接口描述：受理工作目录迁移；复制校验完成后再切换注册表并清理旧位置。

### 4.17.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | 目标绝对路径（必须为空目录或尚不存在） |

**请求体样例**

```json
{
  "path": "string"
}
```

### 4.17.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 迁移任务句柄（GET /api/tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.18 ②类「放弃迁移」

### 4.18.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate/abandon-copy`

请求方式：`POST`

接口描述：②类「放弃迁移」：删掉没切换过去的副本并结清记录，原目录与注册表不动。

### 4.18.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | ②类＝未切换的副本路径；③类＝要退回的原目录路径 |

**请求体样例**

```json
{
  "path": "string"
}
```

### 4.18.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | 处置后该工作目录的注册绝对路径 |

**响应数据样例**

```json
{
  "path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.19 ③类「放弃迁移」

### 4.19.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate/abandon-switchover`

请求方式：`POST`

接口描述：③类「放弃迁移」：注册表退回原目录、删掉新目录，记录标 cleaned。

### 4.19.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | ②类＝未切换的副本路径；③类＝要退回的原目录路径 |

**请求体样例**

```json
{
  "path": "string"
}
```

### 4.19.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | 处置后该工作目录的注册绝对路径 |

**响应数据样例**

```json
{
  "path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.20 按迁移记录重试清理旧目录

### 4.20.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate/cleanup`

请求方式：`POST`

接口描述：按迁移记录重试清理旧目录；发现新增或改写内容时保留现场。

### 4.20.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| confirm_changed | boolean | 非必须 | 旧目录在迁移后被改动过时，是否已由用户二次确认（格 16）；默认：false |
| old_path | string | 必须 | 迁移结果返回的旧目录绝对路径 |

**请求体样例**

```json
{
  "confirm_changed": false,
  "old_path": "string"
}
```

### 4.20.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| cleanup_pending | boolean | 必须 | 旧目录是否仍未清理 |
| old_path | string | 必须 | 旧目录绝对路径 |

**响应数据样例**

```json
{
  "cleanup_pending": false,
  "old_path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.21 处置未完结迁移前取证

### 4.21.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate/evidence`

请求方式：`GET`

接口描述：处置未完结迁移前取证：旧位置在不在、被改动过没有、新位置能不能退。

### 4.21.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| old_path | string | 必须 | — |

### 4.21.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| old_changed | boolean | 必须 | 旧目录内容与迁移记录不一致（新增／缺失／大小变了） |
| old_present | boolean | 必须 | 旧目录仍在盘上 |
| old_replaced | boolean | 必须 | 旧路径现在指的是另一个目录（同名重建过），与迁移记录不是同一份数据 |
| target_in_use | boolean | 必须 | 新目录已投入使用（内容变动或已有运行记录），不可退回 |

**响应数据样例**

```json
{
  "old_changed": false,
  "old_present": false,
  "old_replaced": false,
  "target_in_use": false
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `422`：请求参数校验失败

## 4.22 发现服务重启后仍需处置的副本与旧位置

### 4.22.1 基本信息

请求路径：`/api/workdirs/{wid}/relocate/status`

请求方式：`GET`

接口描述：发现服务重启后仍需处置的副本与旧位置。

### 4.22.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.22.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 迁移中断后的持久状态 |
| \|- old_path | string | 必须 | 迁移记录中的原目录绝对路径 |
| \|- path | string | 必须 | 迁移记录中的目标目录绝对路径 |
| \|- status | string | 必须 | 待清理旧位置 / 保留副本 / 注册表位置已变化；可选值：cleanup-pending、copy-retained、location-changed |

**响应数据样例**

```json
[
  {
    "old_path": "string",
    "path": "string",
    "status": "cleanup-pending"
  }
]
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `422`：请求参数校验失败

## 4.23 扫描工作目录现状的发车前摘要

### 4.23.1 基本信息

请求路径：`/api/workdirs/{wid}/scan-preview`

请求方式：`GET`

接口描述：扫描工作目录现状的发车前摘要（导入素材弹窗的「扫描到 N 项」行）。

只读现算不落任何状态：total / images / videos 数「登记在册且在盘」的素材
（本次跑批会逐张处理的部分）；unimported 列出不会成为条目的文件与原因。
新建批次表单不吃这条——那时目录还没登记，它扫的是来源目录
（`GET /api/filesystem/source-scan`）。

### 4.23.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.23.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| images | integer | 必须 | 其中图片数 |
| total | integer | 必须 | 会被处理（导入／打标）的素材总数 |
| unimported | object[] | 必须 | 不会成为条目的文件清单 |
| \|- limit | integer | 非必须 | 可空 |
| \|- media | string | 必须 | 媒体形态：image / video / file |
| \|- name | string | 必须 | 文件名 |
| \|- reason | string | 必须 | 不会成为条目的原因（标准措辞） |
| \|- size | integer | 必须 | 文件字节数 |
| videos | integer | 必须 | 其中视频数 |

**响应数据样例**

```json
{
  "images": 0,
  "total": 0,
  "unimported": [
    {
      "limit": 0,
      "media": "string",
      "name": "string",
      "reason": "string",
      "size": 0
    }
  ],
  "videos": 0
}
```

**其他响应**

- `404`：工作目录不存在
- `422`：请求参数校验失败

## 4.24 当前在盘素材数量与字节数

### 4.24.1 基本信息

请求路径：`/api/workdirs/{wid}/stats`

请求方式：`GET`

接口描述：当前在盘素材数量与字节数，含尚未登记的素材。

### 4.24.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 4.24.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| asset_bytes | integer | 必须 | 当前素材字节数（不包含产物与 .dsf） |
| asset_count | integer | 必须 | 当前素材条目数（同主干多扩展只计当前一个） |

**响应数据样例**

```json
{
  "asset_bytes": 0,
  "asset_count": 0
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败

## 4.25 确认后移出仍未登记的文件

### 4.25.1 基本信息

请求路径：`/api/workdirs/{wid}/unimported/remove`

请求方式：`POST`

接口描述：确认后移出仍未登记的文件，并返回保留原始字节的恢复目录。

### 4.25.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| names | string[] | 必须 | — |

**请求体样例**

```json
{
  "names": [
    "string"
  ]
}
```

### 4.25.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| count | integer | 必须 | — |
| recovery_path | string | 必须 | 可空 |

**响应数据样例**

```json
{
  "count": 0,
  "recovery_path": "string"
}
```

**其他响应**

- `400`：请求不合法
- `404`：资源不存在
- `409`：状态冲突
- `422`：请求参数校验失败
