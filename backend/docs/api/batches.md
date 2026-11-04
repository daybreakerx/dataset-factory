# 5. 批次（策略实例）

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 5.1 列出工作目录全部批次

### 5.1.1 基本信息

请求路径：`/api/workdirs/{wid}/batches`

请求方式：`GET`

接口描述：列出工作目录全部批次（按序号升序，含停用的——设置页要能召回）。

打标页顶栏策略下拉与工作目录设置页策略区块的数据源。

### 5.1.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 5.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 批次摘要——列表 / 详情 / 配置补丁 / 停用召回的响应体。 组合全文在快照文件（.dsf/strategies/sN.json），本视图只带元数据； product_count 供删除确认弹窗展示「将删多少个产物」 |
| \|- active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| \|- benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| \|- created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| \|- description | string | 必须 | 说明文字 |
| \|- id | string | 必须 | 批次标识（sN 形式，如 s1） |
| \|- name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| \|- product_count | integer | 必须 | 该批次现有产物 txt 数 |
| \|- run_done | integer | 非必须 | 可空 |
| \|- run_status | string | 非必须 | 可空 |
| \|- run_total | integer | 非必须 | 可空 |
| \|- seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
[
  {
    "active": false,
    "benchmark": false,
    "created_at": "string",
    "description": "string",
    "id": "string",
    "name": "string",
    "product_count": 0,
    "run_done": 0,
    "run_status": "string",
    "run_total": 0,
    "seq": 0
  }
]
```

**其他响应**

- `422`：请求参数校验失败

## 5.2 新建批次

### 5.2.1 基本信息

请求路径：`/api/workdirs/{wid}/batches`

请求方式：`POST`

接口描述：新建批次：library = copy-on-apply 应用库策略（记来源）/ scratch = 从零配置。

201 + Location 指向新批次（REST 惯例：创建成功告诉客户端新资源在哪）。

### 5.2.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| description | string | 非必须 | 可空 |
| endpoint_id | string | 非必须 | 可空 |
| id | string | 非必须 | 可空 |
| name | string | 非必须 | 可空 |
| prompt_id | string | 非必须 | 可空 |
| skill_ids | string[] | 非必须 | 可空 |
| type | string | 必须 | 新建方式：library（应用库策略）或 scratch（从零配置） |

**请求体样例**

```json
{
  "description": "string",
  "endpoint_id": "string",
  "id": "string",
  "name": "string",
  "prompt_id": "string",
  "skill_ids": [
    "string"
  ],
  "type": "string"
}
```

### 5.2.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `400`：引用不存在（problem+json: strategy-refs-invalid）
- `404`：wid 或库策略不存在（workdir-not-found / strategy-not-found）
- `422`：请求体按 type 缺必填字段（FastAPI 校验）

## 5.3 删除批次

### 5.3.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}`

请求方式：`DELETE`

接口描述：删除批次：产物 + 快照 + state 记录与排除名单一并移除、重试名单出清。

重试名单的结构归 runs 域，与 CLI 共用删除编排。删前告知条数由界面负责
（批次视图的 product_count 即数据源）；运行锁占用时拒绝删除。

### 5.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.3.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.4 按序号查单个批次

### 5.4.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}`

请求方式：`GET`

接口描述：按序号查单个批次（新建 201 的 Location 指向这里，可解析）。

### 5.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.4.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.5 改名 / 描述

### 5.5.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}`

请求方式：`PATCH`

接口描述：改名 / 描述（纯显示元数据）。

组合不可改——工作目录下的策略是库策略的应用副本（copy-on-apply），
库端编辑不传染、已应用批次不提供就地改组合；想换组合 = 新建批次。
「保存策略」钮的落点是策略库（PUT /api/strategies/{id}），不是这里。

### 5.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| description | string | 非必须 | 可空 |
| name | string | 非必须 | 可空 |

**请求体样例**

```json
{
  "description": "string",
  "name": "string"
}
```

### 5.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求体含未声明字段（组合不可改，extra=forbid）

## 5.6 置位基准位

### 5.6.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/benchmark`

请求方式：`POST`

接口描述：置位基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次）。

### 5.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.6.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.7 把条目移出排除打包名单

### 5.7.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/exclusions`

请求方式：`DELETE`

接口描述：把条目移出排除打包名单（撤销排除），返回当前名单。

### 5.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| items | string[] | 必须 | 条目清单（素材主干，如 cat_001） |

**请求体样例**

```json
{
  "items": [
    "string"
  ]
}
```

### 5.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | 批次标识（sN 形式） |
| items | string[] | 必须 | 当前排除名单（追加序） |
| seq | integer | 必须 | 序号 |

**响应数据样例**

```json
{
  "id": "string",
  "items": [
    "string"
  ],
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.8 把条目加入排除打包名单

### 5.8.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/exclusions`

请求方式：`POST`

接口描述：把条目加入排除打包名单（幂等去重），返回当前名单。

名单随批次元数据持久、跨会话存活；改动经 mutate_state 在状态锁内完成。

### 5.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| items | string[] | 必须 | 条目清单（素材主干，如 cat_001） |

**请求体样例**

```json
{
  "items": [
    "string"
  ]
}
```

### 5.8.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | 批次标识（sN 形式） |
| items | string[] | 必须 | 当前排除名单（追加序） |
| seq | integer | 必须 | 序号 |

**响应数据样例**

```json
{
  "id": "string",
  "items": [
    "string"
  ],
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.9 停用批次

### 5.9.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/hide`

请求方式：`POST`

接口描述：停用批次：不出现在下拉 / 列表 / 打包选项，产物全部保留。

该批次正在跑批则中断本次运行（design 定案「停用 = 停用」沿用手动停止语义）：
查运行注册表命中本批次即置位协作取消，当前条目在安全点停下。

### 5.9.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.9.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.10 只读返回已保存的全文

### 5.10.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/snapshot`

请求方式：`GET`

接口描述：只读返回已保存的全文；哈希不一致仅标记，不改变运行资格。

### 5.10.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.10.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| built_at | string | 必须 | — |
| changed | boolean | 必须 | — |
| endpoint | object | 必须 | 快照端点的公开配置白名单，不返回凭据字段。 id 仅 ID 化（2026-09-23）之后建的批次携带——旧快照没有这个键，视图按 None 呈现 |
| \|- api_format | string | 必须 | — |
| \|- base_url | string | 必须 | — |
| \|- id | string | 非必须 | 可空 |
| \|- model | string | 必须 | — |
| \|- name | string | 必须 | — |
| \|- request_params | object | 必须 | — |
| \|- sha256 | string | 必须 | — |
| prompt | object | 必须 | 快照中的提示词或 Skill 全文 |
| \|- body | string | 必须 | — |
| \|- name | string | 必须 | — |
| \|- sha256 | string | 必须 | — |
| recorded_sha256 | string | 必须 | 可空 |
| sha256 | string | 必须 | — |
| skills | object[] | 必须 | — |
| \|- files | object[] | 必须 | — |
| \|- \|- body | string | 必须 | — |
| \|- \|- path | string | 必须 | — |
| \|- \|- sha256 | string | 必须 | — |
| \|- name | string | 必须 | — |
| tool_version | string | 必须 | — |

**响应数据样例**

```json
{
  "built_at": "string",
  "changed": false,
  "endpoint": {
    "api_format": "string",
    "base_url": "string",
    "id": "string",
    "model": "string",
    "name": "string",
    "request_params": {},
    "sha256": "string"
  },
  "prompt": {
    "body": "string",
    "name": "string",
    "sha256": "string"
  },
  "recorded_sha256": "string",
  "sha256": "string",
  "skills": [
    {
      "files": [
        {
          "body": "string",
          "path": "string",
          "sha256": "string"
        }
      ],
      "name": "string"
    }
  ],
  "tool_version": "string"
}
```

**其他响应**

- `404`：工作目录、批次或快照不存在，或快照损坏
- `422`：请求参数校验失败

## 5.11 复位基准位

### 5.11.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/unbenchmark`

请求方式：`POST`

接口描述：复位基准位（恢复可跑批）。

### 5.11.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.11.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 5.12 召回已停用的批次

### 5.12.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/unhide`

请求方式：`POST`

接口描述：召回已停用的批次。

### 5.12.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 5.12.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| active | boolean | 必须 | 是否启用（False = 已停用，不出现在下拉 / 列表 / 打包选项） |
| benchmark | boolean | 必须 | 基准位：产物为摆放的参照、禁跑批（打分页指定基准的批次） |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 批次标识（sN 形式，如 s1） |
| name | string | 必须 | 策略显示名（纯显示别名，可改、允许重名） |
| product_count | integer | 必须 | 该批次现有产物 txt 数 |
| run_done | integer | 非必须 | 可空 |
| run_status | string | 非必须 | 可空 |
| run_total | integer | 非必须 | 可空 |
| seq | integer | 必须 | 序号（只增不复用） |

**响应数据样例**

```json
{
  "active": false,
  "benchmark": false,
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "product_count": 0,
  "run_done": 0,
  "run_status": "string",
  "run_total": 0,
  "seq": 0
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败
