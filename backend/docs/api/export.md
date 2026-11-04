# 9. 导出

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 9.1 受理当前批次导出

### 9.1.1 基本信息

请求路径：`/api/workdirs/{wid}/export`

请求方式：`POST`

接口描述：受理当前批次导出；任务完成返回路径和同源下载地址。

### 9.1.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 必须 | 所选批次标识（sN） |
| mode | string | 非必须 | 默认："current" |
| sequential | boolean | 非必须 | 顺序重命名；关闭时保留原文件名并检查非 ASCII 风险；默认：true |

**请求体样例**

```json
{
  "batch": "string",
  "mode": "current",
  "sequential": true
}
```

### 9.1.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| task_id | string | 必须 | 任务句柄（GET /tasks/{id} 轮询） |

**响应数据样例**

```json
{
  "task_id": "string"
}
```

**其他响应**

- `400`：导出参数或文件路径不合法
- `404`：工作目录、批次或交付文件不存在
- `409`：批次已停用
- `422`：请求参数校验失败
- `500`：工作目录元数据或运行流水损坏

## 9.2 仅下载本工具命名的完成包

### 9.2.1 基本信息

请求路径：`/api/workdirs/{wid}/export/files/{filename}`

请求方式：`GET`

接口描述：仅下载本工具命名的完成包，临时文件与其他元数据均不可寻址。

### 9.2.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| filename | string | 必须 | — |

### 9.2.3 响应数据

响应状态：`200`

**响应格式**：`application/zip`

二进制内容。

**其他响应**

- `400`：导出参数或文件路径不合法
- `404`：工作目录、批次或交付文件不存在
- `409`：批次已停用
- `422`：请求参数校验失败
- `500`：工作目录元数据或运行流水损坏

## 9.3 按当前批次返回实时计划

### 9.3.1 基本信息

请求路径：`/api/workdirs/{wid}/export/plan`

请求方式：`GET`

接口描述：按当前批次返回实时计划，开关改变时重新计算输出名与兼容性提示。

### 9.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 必须 | — |
| sequential | boolean | 非必须 | 默认：true |

### 9.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | integer | 必须 | 批次序号（sN 的 N） |
| excluded | object[] | 必须 | 排除记录与原因 |
| \|- asset_bytes | integer | 非必须 | 素材字节数；默认：0 |
| \|- asset_name | string | 非必须 | 可空 |
| \|- caption_bytes | integer | 非必须 | caption 字节数；默认：0 |
| \|- caption_name | string | 非必须 | 可空 |
| \|- integrity | string | 非必须 | 素材完整性结论（排除行可为 null）；可空；可选值：valid、changed、unknown、missing、unreadable、null |
| \|- item | string | 必须 | 素材主干（导入顺序的唯一引用） |
| \|- name | string | 必须 | 工作目录中的素材文件名 |
| \|- name_conflict | boolean | 非必须 | 关态同名行（仅大小写不同）标记：仍入包，界面行内挂琥珀提示（2026-10-13 稿㉑）；默认：false |
| \|- reason | string | 非必须 | 可空 |
| \|- recoverable | boolean | 非必须 | 可空 |
| \|- source | string | 非必须 | 可空 |
| included | object[] | 必须 | 将入包的配对 |
| \|- asset_bytes | integer | 非必须 | 素材字节数；默认：0 |
| \|- asset_name | string | 非必须 | 可空 |
| \|- caption_bytes | integer | 非必须 | caption 字节数；默认：0 |
| \|- caption_name | string | 非必须 | 可空 |
| \|- integrity | string | 非必须 | 素材完整性结论（排除行可为 null）；可空；可选值：valid、changed、unknown、missing、unreadable、null |
| \|- item | string | 必须 | 素材主干（导入顺序的唯一引用） |
| \|- name | string | 必须 | 工作目录中的素材文件名 |
| \|- name_conflict | boolean | 非必须 | 关态同名行（仅大小写不同）标记：仍入包，界面行内挂琥珀提示（2026-10-13 稿㉑）；默认：false |
| \|- reason | string | 非必须 | 可空 |
| \|- recoverable | boolean | 非必须 | 可空 |
| \|- source | string | 非必须 | 可空 |
| non_ascii_names | boolean | 必须 | 关闭顺序重命名后，将入包素材是否含非 ASCII 文件名 |
| sequential | boolean | 必须 | 是否启用顺序重命名（默认开启） |
| total_bytes | integer | 必须 | 未压缩的字节总计 |

**响应数据样例**

```json
{
  "batch": 0,
  "excluded": [
    {
      "asset_bytes": 0,
      "asset_name": "string",
      "caption_bytes": 0,
      "caption_name": "string",
      "integrity": "valid",
      "item": "string",
      "name": "string",
      "name_conflict": false,
      "reason": "string",
      "recoverable": false,
      "source": "string"
    }
  ],
  "included": [
    {
      "asset_bytes": 0,
      "asset_name": "string",
      "caption_bytes": 0,
      "caption_name": "string",
      "integrity": "valid",
      "item": "string",
      "name": "string",
      "name_conflict": false,
      "reason": "string",
      "recoverable": false,
      "source": "string"
    }
  ],
  "non_ascii_names": false,
  "sequential": false,
  "total_bytes": 0
}
```

**其他响应**

- `400`：导出参数或文件路径不合法
- `404`：工作目录、批次或交付文件不存在
- `409`：批次已停用
- `422`：请求参数校验失败
- `500`：工作目录元数据或运行流水损坏
