# 12. Skill 库

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 12.1 列出全部 skill

### 12.1.1 基本信息

请求路径：`/api/skills`

请求方式：`GET`

接口描述：列出全部 skill（含启用状态）。

### 12.1.2 请求参数

无

### 12.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | skill 条目 |
| \|- body_chars | integer | 必须 | 注入正文字符数（SKILL.md + references/ 全部文件，即打标请求的注入量） |
| \|- damage_file | string | 必须 | 损坏涉及的包内相对路径（如 references/h3.md）；健康包为空串 |
| \|- damage_kind | string | 必须 | 可空；可选值：frontmatter-corrupt、not-utf8、assembly-failed |
| \|- description | string | 必须 | — |
| \|- enabled | boolean | 必须 | — |
| \|- id | string | 必须 | skill ID（内部稳定身份，不随改名变化） |
| \|- name | string | 必须 | 显示名（取自 SKILL.md frontmatter，可改、允许重名） |

**响应数据样例**

```json
[
  {
    "body_chars": 0,
    "damage_file": "string",
    "damage_kind": "frontmatter-corrupt",
    "description": "string",
    "enabled": false,
    "id": "string",
    "name": "string"
  }
]
```

## 12.2 从本机路径导入 skill

### 12.2.1 基本信息

请求路径：`/api/skills/import`

请求方式：`POST`

接口描述：从本机路径导入 skill（默认启用）：目录整包复制；单个文件按 SKILL.md 单文件导入。

目录源走 agentskills.io 标准整包复制；指向一个 ``.md`` 文件时视为「无文件夹结构的
单文件 skill」——文件整体按 SKILL.md 交付，名称 / 描述取自它的 frontmatter。
同显示名的包可并存（身份是 ID，导入不再拒绝重名）。

### 12.2.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | skill 目录的本地路径（服务端可访问） |

**请求体样例**

```json
{
  "path": "string"
}
```

### 12.2.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| damage_kind | string | 必须 | 可空；可选值：frontmatter-corrupt、not-utf8、assembly-failed |
| description | string | 必须 | — |
| enabled | boolean | 必须 | — |
| id | string | 必须 | 新 skill 的稳定 ID（后续寻址用） |
| import_error | string | 必须 | 可空 |
| name | string | 必须 | — |
| total_bytes | integer | 必须 | — |
| transcoded | object[] | 必须 | 导入时被转码成 UTF-8 的文件清单（原编码已探测）；未发生转码为空表 |
| \|- from_encoding | string | 必须 | 探测出的原编码 |
| \|- path | string | 必须 | 包内相对路径 |

**响应数据样例**

```json
{
  "damage_kind": "frontmatter-corrupt",
  "description": "string",
  "enabled": false,
  "id": "string",
  "import_error": "string",
  "name": "string",
  "total_bytes": 0,
  "transcoded": [
    {
      "from_encoding": "string",
      "path": "string"
    }
  ]
}
```

**其他响应**

- `400`：路径不存在 / 格式不合法
- `422`：请求参数校验失败

## 12.3 从浏览器上传的文件集导入 skill 包

### 12.3.1 基本信息

请求路径：`/api/skills/import-upload`

请求方式：`POST`

接口描述：从浏览器上传的文件集导入 skill 包（文件夹选择器 / 拖拽；传内容不传路径）。

### 12.3.2 请求参数

**请求体格式**：`multipart/form-data`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| files | file[] | 必须 | — |

**请求体样例**

```json
{
  "files": [
    "<binary>"
  ]
}
```

### 12.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| damage_kind | string | 必须 | 可空；可选值：frontmatter-corrupt、not-utf8、assembly-failed |
| description | string | 必须 | — |
| enabled | boolean | 必须 | — |
| id | string | 必须 | 新 skill 的稳定 ID（后续寻址用） |
| import_error | string | 必须 | 可空 |
| name | string | 必须 | — |
| total_bytes | integer | 必须 | — |
| transcoded | object[] | 必须 | 导入时被转码成 UTF-8 的文件清单（原编码已探测）；未发生转码为空表 |
| \|- from_encoding | string | 必须 | 探测出的原编码 |
| \|- path | string | 必须 | 包内相对路径 |

**响应数据样例**

```json
{
  "damage_kind": "frontmatter-corrupt",
  "description": "string",
  "enabled": false,
  "id": "string",
  "import_error": "string",
  "name": "string",
  "total_bytes": 0,
  "transcoded": [
    {
      "from_encoding": "string",
      "path": "string"
    }
  ]
}
```

**其他响应**

- `400`：上传内容不合法（缺 SKILL.md / 文件名穿越 / 格式非法）
- `422`：请求参数校验失败

## 12.4 删除 skill

### 12.4.1 基本信息

请求路径：`/api/skills/{sid}`

请求方式：`DELETE`

接口描述：删除 skill（整目录移除）。

### 12.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |

### 12.4.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：skill 不存在
- `422`：请求参数校验失败

## 12.5 停用 skill

### 12.5.1 基本信息

请求路径：`/api/skills/{sid}/disable`

请求方式：`POST`

接口描述：停用 skill（保留在库中，打标不注入）。

### 12.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |

### 12.5.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：skill 不存在
- `422`：请求参数校验失败

## 12.6 启用 skill

### 12.6.1 基本信息

请求路径：`/api/skills/{sid}/enable`

请求方式：`POST`

接口描述：启用 skill。

### 12.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |

### 12.6.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：skill 不存在
- `422`：请求参数校验失败

## 12.7 列出技能包内文件

### 12.7.1 基本信息

请求路径：`/api/skills/{sid}/files`

请求方式：`GET`

接口描述：列出技能包内文件（角色标注：SKILL.md 与 references/ 可预览，assets / scripts 灰显占位）。

### 12.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |

### 12.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| files | object[] | 必须 | — |
| \|- path | string | 必须 | 包内相对路径（POSIX 风格，如 SKILL.md、references/h3.md） |
| \|- previewable | boolean | 必须 | 是否可通过文件内容端点预览 |
| \|- role | string | 必须 | 角色：skill=注入源 / reference=参考资料（两者可预览）；asset、script、other=不参与注入且不可预览 |
| id | string | 必须 | — |
| name | string | 必须 | — |

**响应数据样例**

```json
{
  "files": [
    {
      "path": "string",
      "previewable": false,
      "role": "string"
    }
  ],
  "id": "string",
  "name": "string"
}
```

**其他响应**

- `404`：skill 不存在
- `422`：请求参数校验失败

## 12.8 读技能包内一个可预览文件的文本内容

### 12.8.1 基本信息

请求路径：`/api/skills/{sid}/files/{path}`

请求方式：`GET`

接口描述：读技能包内一个可预览文件的文本内容（UTF-8；仅 SKILL.md 与 references/ 开放）。

### 12.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |
| path | string | 必须 | — |

### 12.8.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| content | string | 必须 | — |
| path | string | 必须 | — |

**响应数据样例**

```json
{
  "content": "string",
  "path": "string"
}
```

**其他响应**

- `400`：路径不合法 / 文件不参与预览 / 内容不是 UTF-8 文本
- `404`：skill 或包内文件不存在
- `422`：请求参数校验失败

## 12.9 写回现有技能文本文件

### 12.9.1 基本信息

请求路径：`/api/skills/{sid}/files/{path}`

请求方式：`PUT`

接口描述：写回现有技能文本文件，SKILL.md 同时校验其 frontmatter。

### 12.9.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |
| path | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| content | string | 必须 | — |
| description | string | 非必须 | 可空 |
| original_content | string | 必须 | — |

**请求体样例**

```json
{
  "content": "string",
  "description": "string",
  "original_content": "string"
}
```

### 12.9.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| content | string | 必须 | — |
| path | string | 必须 | — |

**响应数据样例**

```json
{
  "content": "string",
  "path": "string"
}
```

**其他响应**

- `400`：文件或内容不合法
- `404`：文件不存在
- `409`：文件已被其他写者修改
- `422`：请求参数校验失败

## 12.10 改显示名

### 12.10.1 基本信息

请求路径：`/api/skills/{sid}/rename`

请求方式：`POST`

接口描述：改显示名（只写 SKILL.md frontmatter 的 name 字段；引用存 ID、不受影响）。

### 12.10.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| sid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| new_name | string | 必须 | 新显示名（可改、允许重名） |

**请求体样例**

```json
{
  "new_name": "string"
}
```

### 12.10.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：skill 不存在
- `422`：请求参数校验失败
