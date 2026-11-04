# 3. 服务器目录

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 3.1 列出服务器当前层目录

### 3.1.1 基本信息

请求路径：`/api/filesystem`

请求方式：`GET`

接口描述：列出服务器当前层目录，可按后缀筛选文件；默认从用户主目录开始。

浏览范围由服务进程的系统权限决定；文件预览端点继续使用各自的路径边界。
扫描时消失或无权读取的单项计入 unavailable_count，不影响其他条目。

### 3.1.2 请求参数

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 非必须 | — |
| show_files | boolean | 非必须 | 默认：false |
| show_hidden | boolean | 非必须 | 默认：false |
| suffixes | string[] | 非必须 | — |

### 3.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| entries | object[] | 必须 | — |
| \|- is_empty | boolean | 必须 | 可空 |
| \|- kind | string | 必须 | 可选值：directory、file |
| \|- media | string | 必须 | 可选值：image、video、file |
| \|- modified_at | string | 必须 | — |
| \|- name | string | 必须 | — |
| \|- path | string | 必须 | — |
| \|- size | integer | 必须 | 可空 |
| hostname | string | 必须 | — |
| is_empty | boolean | 必须 | — |
| parent | string | 必须 | 可空 |
| path | string | 必须 | — |
| system | string | 必须 | — |
| unavailable_count | integer | 必须 | — |

**响应数据样例**

```json
{
  "entries": [
    {
      "is_empty": false,
      "kind": "directory",
      "media": "image",
      "modified_at": "string",
      "name": "string",
      "path": "string",
      "size": 0
    }
  ],
  "hostname": "string",
  "is_empty": false,
  "parent": "string",
  "path": "string",
  "system": "string",
  "unavailable_count": 0
}
```

**其他响应**

- `400`：路径无效或不是目录
- `403`：服务进程无权读取目录
- `404`：目录不存在
- `422`：请求参数校验失败
- `500`：目录读取失败

## 3.2 按后端环境报告能力

### 3.2.1 基本信息

请求路径：`/api/filesystem/capabilities`

请求方式：`GET`

接口描述：按后端环境报告能力，不推断浏览器是否与后端同机。

### 3.2.2 请求参数

无

### 3.2.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| open_in_file_manager | boolean | 必须 | — |

**响应数据样例**

```json
{
  "open_in_file_manager": false
}
```

## 3.3 创建一层新目录，已有同名项不覆盖

### 3.3.1 基本信息

请求路径：`/api/filesystem/directories`

请求方式：`POST`

接口描述：创建一层新目录，已有同名项不覆盖；文件操作失败明确反馈。

### 3.3.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| name | string | 必须 | — |
| parent | string | 必须 | — |

**请求体样例**

```json
{
  "name": "string",
  "parent": "string"
}
```

### 3.3.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | — |

**响应数据样例**

```json
{
  "path": "string"
}
```

**其他响应**

- `422`：请求参数校验失败

## 3.4 在后端的桌面文件管理器中显示目录

### 3.4.1 基本信息

请求路径：`/api/filesystem/open`

请求方式：`POST`

接口描述：在后端的桌面文件管理器中显示目录，不读取其文件内容。

### 3.4.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | — |

**请求体样例**

```json
{
  "path": "string"
}
```

### 3.4.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `422`：请求参数校验失败

## 3.5 受理目录改名

### 3.5.1 基本信息

请求路径：`/api/filesystem/rename`

请求方式：`POST`

接口描述：受理目录改名，已登记工作目录通过迁移流程保留身份和恢复记录。

### 3.5.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| new_name | string | 必须 | 新的目录名，不含路径分隔符 |
| path | string | 必须 | 现有目录的绝对路径 |

**请求体样例**

```json
{
  "new_name": "string",
  "path": "string"
}
```

### 3.5.3 响应数据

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

## 3.6 按「素材来源目录」预演一次导入

### 3.6.1 基本信息

请求路径：`/api/filesystem/source-scan`

请求方式：`GET`

接口描述：按「素材来源目录」预演一次导入：会收多少张、哪些收不进来、为什么。

新建批次表单的扫描钮吃这条——点扫描时目录还没登记（没有 wid），扫描对象是
素材来源目录本身，与工作目录无关（2026-10-09 用户裁「扫描独立」）。只读现算、
不落任何状态。

### 3.6.2 请求参数

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | — |

### 3.6.3 响应数据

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

- `400`：路径无效（相对路径或含空字符）
- `404`：目录不存在或不是目录
- `422`：请求参数校验失败
