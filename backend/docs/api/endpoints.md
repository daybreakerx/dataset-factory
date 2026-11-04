# 2. 端点配置

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 2.1 列出全部端点配置

### 2.1.1 基本信息

请求路径：`/api/endpoints`

请求方式：`GET`

接口描述：列出全部端点配置（按名称排序；密钥只报有无）。

### 2.1.2 请求参数

无

### 2.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 端点配置概要——列表 / 创建 / 更新的响应体，密钥只报有无、绝不回内容 |
| \|- api_format | string | 必须 | API 调用格式（一期仅 OpenAI Chat Completions） |
| \|- base_url | string | 必须 | 端点地址 |
| \|- has_api_key | boolean | 必须 | 是否已存密钥（只报有无） |
| \|- id | string | 必须 | 配置 ID（内部稳定身份，目录名即 ID，不随改名变化） |
| \|- model | string | 必须 | 模型名 |
| \|- name | string | 必须 | 显示名（可改、允许重名） |
| \|- request_params | object | 必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认） |
| \|- \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- \|- extra_body | object | 非必须 | 可空 |
| \|- \|- max_retries | integer | 非必须 | 可空 |
| \|- \|- max_tokens | integer | 非必须 | 可空 |
| \|- \|- temperature | number | 非必须 | 可空 |
| \|- \|- timeout_seconds | number | 非必须 | 可空 |
| \|- \|- top_p | number | 非必须 | 可空 |

**响应数据样例**

```json
[
  {
    "api_format": "string",
    "base_url": "string",
    "has_api_key": false,
    "id": "string",
    "model": "string",
    "name": "string",
    "request_params": {
      "enable_thinking": false,
      "extra_body": {},
      "max_retries": 0,
      "max_tokens": 0,
      "temperature": 0,
      "timeout_seconds": 0,
      "top_p": 0
    }
  }
]
```

## 2.2 新增一套端点配置

### 2.2.1 基本信息

请求路径：`/api/endpoints`

请求方式：`POST`

接口描述：新增一套端点配置（创建不改变任何请求行为——请求显式携带端点）。

### 2.2.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| api_format | string | 非必须 | 默认："openai-chat-completions" |
| api_key | string | 非必须 | 可空 |
| base_url | string | 必须 | — |
| model | string | 必须 | — |
| name | string | 必须 | 配置名（即目录名，1–64 字符、不含路径保留字符） |
| request_params | object | 非必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认）；可空 |
| \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- extra_body | object | 非必须 | 可空 |
| \|- max_retries | integer | 非必须 | 可空 |
| \|- max_tokens | integer | 非必须 | 可空 |
| \|- temperature | number | 非必须 | 可空 |
| \|- timeout_seconds | number | 非必须 | 可空 |
| \|- top_p | number | 非必须 | 可空 |

**请求体样例**

```json
{
  "api_format": "openai-chat-completions",
  "api_key": "string",
  "base_url": "string",
  "model": "string",
  "name": "string",
  "request_params": {
    "enable_thinking": false,
    "extra_body": {},
    "max_retries": 0,
    "max_tokens": 0,
    "temperature": 0,
    "timeout_seconds": 0,
    "top_p": 0
  }
}
```

### 2.2.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| api_format | string | 必须 | API 调用格式（一期仅 OpenAI Chat Completions） |
| base_url | string | 必须 | 端点地址 |
| has_api_key | boolean | 必须 | 是否已存密钥（只报有无） |
| id | string | 必须 | 配置 ID（内部稳定身份，目录名即 ID，不随改名变化） |
| model | string | 必须 | 模型名 |
| name | string | 必须 | 显示名（可改、允许重名） |
| request_params | object | 必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认） |
| \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- extra_body | object | 非必须 | 可空 |
| \|- max_retries | integer | 非必须 | 可空 |
| \|- max_tokens | integer | 非必须 | 可空 |
| \|- temperature | number | 非必须 | 可空 |
| \|- timeout_seconds | number | 非必须 | 可空 |
| \|- top_p | number | 非必须 | 可空 |

**响应数据样例**

```json
{
  "api_format": "string",
  "base_url": "string",
  "has_api_key": false,
  "id": "string",
  "model": "string",
  "name": "string",
  "request_params": {
    "enable_thinking": false,
    "extra_body": {},
    "max_retries": 0,
    "max_tokens": 0,
    "temperature": 0,
    "timeout_seconds": 0,
    "top_p": 0
  }
}
```

**其他响应**

- `400`：显示名不合法 / 字段为空 / API 格式暂未支持
- `422`：请求参数校验失败

## 2.3 测试端点连通性

### 2.3.1 基本信息

请求路径：`/api/endpoints/test`

请求方式：`POST`

接口描述：测试端点连通性：用表单当前值两档探测，不必先保存。

密钥三通道（2026-09-21 审计定案，与实调的 resolve_api_key 对齐）：表单值 > 环境变量
DSF_API_KEY > 该配置已存密钥——之前探测不认环境变量通道，会出现「实调能通、测试
连接却报无密钥」的假故障。api_format 是真校验不是摆设：与受支持格式不符时直接给出
可操作失败，不留「改了以为生效」的假字段。

### 2.3.2 请求参数

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| api_format | string | 非必须 | API 调用格式（一期仅 OpenAI Chat Completions；与受支持格式不符直接判失败）；默认："openai-chat-completions" |
| api_key | string | 非必须 | 可空 |
| base_url | string | 必须 | 端点根地址 |
| id | string | 非必须 | 可空 |
| model | string | 必须 | 模型名 |
| request_params | object | 非必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认）；可空 |
| \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- extra_body | object | 非必须 | 可空 |
| \|- max_retries | integer | 非必须 | 可空 |
| \|- max_tokens | integer | 非必须 | 可空 |
| \|- temperature | number | 非必须 | 可空 |
| \|- timeout_seconds | number | 非必须 | 可空 |
| \|- top_p | number | 非必须 | 可空 |

**请求体样例**

```json
{
  "api_format": "openai-chat-completions",
  "api_key": "string",
  "base_url": "string",
  "id": "string",
  "model": "string",
  "request_params": {
    "enable_thinking": false,
    "extra_body": {},
    "max_retries": 0,
    "max_tokens": 0,
    "temperature": 0,
    "timeout_seconds": 0,
    "top_p": 0
  }
}
```

### 2.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| effective_params | object | 非必须 | 可空 |
| latency_ms | number | 必须 | 请求耗时（毫秒；未发出请求时为 0） |
| message | string | 必须 | 结果说明（失败时为分类后的可操作提示） |
| ok | boolean | 必须 | 是否连通 |

**响应数据样例**

```json
{
  "effective_params": {},
  "latency_ms": 0,
  "message": "string",
  "ok": false
}
```

**其他响应**

- `422`：请求参数校验失败

## 2.4 删除一套端点配置

### 2.4.1 基本信息

请求路径：`/api/endpoints/{cid}`

请求方式：`DELETE`

接口描述：删除一套端点配置（连同其密钥文件；不再有任何前置拦截——悬空引用由建批时的「引用缺失」报错与 `dsf strategy rebind` 兜底）。

### 2.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| cid | string | 必须 | — |

### 2.4.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：配置不存在
- `422`：请求参数校验失败

## 2.5 更新一套配置的端点字段

### 2.5.1 基本信息

请求路径：`/api/endpoints/{cid}`

请求方式：`PUT`

接口描述：更新一套配置的端点字段；api_key 缺省沿用已存密钥、参数块缺省沿用已有参数。

带 ``new_name`` 时改显示名（只写 config.json 的 name 字段；显示名允许重名，
无冲突语义——身份是 ID）。

### 2.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| cid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| api_format | string | 非必须 | 默认："openai-chat-completions" |
| api_key | string | 非必须 | 可空 |
| base_url | string | 必须 | — |
| model | string | 必须 | — |
| new_name | string | 非必须 | 可空 |
| request_params | object | 非必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认）；可空 |
| \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- extra_body | object | 非必须 | 可空 |
| \|- max_retries | integer | 非必须 | 可空 |
| \|- max_tokens | integer | 非必须 | 可空 |
| \|- temperature | number | 非必须 | 可空 |
| \|- timeout_seconds | number | 非必须 | 可空 |
| \|- top_p | number | 非必须 | 可空 |

**请求体样例**

```json
{
  "api_format": "openai-chat-completions",
  "api_key": "string",
  "base_url": "string",
  "model": "string",
  "new_name": "string",
  "request_params": {
    "enable_thinking": false,
    "extra_body": {},
    "max_retries": 0,
    "max_tokens": 0,
    "temperature": 0,
    "timeout_seconds": 0,
    "top_p": 0
  }
}
```

### 2.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| api_format | string | 必须 | API 调用格式（一期仅 OpenAI Chat Completions） |
| base_url | string | 必须 | 端点地址 |
| has_api_key | boolean | 必须 | 是否已存密钥（只报有无） |
| id | string | 必须 | 配置 ID（内部稳定身份，目录名即 ID，不随改名变化） |
| model | string | 必须 | 模型名 |
| name | string | 必须 | 显示名（可改、允许重名） |
| request_params | object | 必须 | 一套端点配置的请求参数（生成 + 传输），随配置存于其 config.json。 所有键都可缺省：null = 不设该参数（请求时用端点自身默认或工具内置默认） |
| \|- enable_thinking | boolean | 非必须 | 可空 |
| \|- extra_body | object | 非必须 | 可空 |
| \|- max_retries | integer | 非必须 | 可空 |
| \|- max_tokens | integer | 非必须 | 可空 |
| \|- temperature | number | 非必须 | 可空 |
| \|- timeout_seconds | number | 非必须 | 可空 |
| \|- top_p | number | 非必须 | 可空 |

**响应数据样例**

```json
{
  "api_format": "string",
  "base_url": "string",
  "has_api_key": false,
  "id": "string",
  "model": "string",
  "name": "string",
  "request_params": {
    "enable_thinking": false,
    "extra_body": {},
    "max_retries": 0,
    "max_tokens": 0,
    "temperature": 0,
    "timeout_seconds": 0,
    "top_p": 0
  }
}
```

**其他响应**

- `400`：字段为空 / API 格式暂未支持 / 显示名不合法
- `404`：配置不存在
- `422`：请求参数校验失败
