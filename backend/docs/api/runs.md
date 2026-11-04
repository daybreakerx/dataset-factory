# 7. 跑批

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 7.1 整体清空本批次的重试列表

### 7.1.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/retry-list`

请求方式：`DELETE`

接口描述：整体清空本批次的重试列表（其他批次的名单不动），返回空名单。

### 7.1.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 7.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | 批次标识（sN 形式） |
| items | string[] | 必须 | 当前重试名单（名单顺序即重试顺序） |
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

## 7.2 把条目加入重试列表

### 7.2.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/retry-list`

请求方式：`POST`

接口描述：把条目加入重试列表（幂等去重），返回当前名单（名单顺序即重试顺序）。

只收「已完成」与「可重试的未完成」条目——排队中无需重试、缺失要
先补素材、不可重试失败要先解决格式问题；资格用当刻的条目视图现判。改动经
mutate_state 在状态锁内完成；运行期写入照常受理（本次运行按启动时的快照执行）。

### 7.2.2 请求参数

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

### 7.2.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | 批次标识（sN 形式） |
| items | string[] | 必须 | 当前重试名单（名单顺序即重试顺序） |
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
- `422`：有不可入列的条目（problem+json: retry-item-not-eligible），rejections 扩展字段带逐条原因；整体拒绝、不做部分入列

## 7.3 把一个条目移出重试列表

### 7.3.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/retry-list/{item}`

请求方式：`DELETE`

接口描述：把一个条目移出重试列表（幂等：不在名单里时原样返回），返回当前名单。

### 7.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |
| item | string | 必须 | — |

### 7.3.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| id | string | 必须 | 批次标识（sN 形式） |
| items | string[] | 必须 | 当前重试名单（名单顺序即重试顺序） |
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

## 7.4 受理一次跑批

### 7.4.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs`

请求方式：`POST`

接口描述：受理一次跑批：同步预检 + 登记注册表 + 后台线程执行，202 立即返回。

预检在受理之前完成（批次存在 / 活跃 / 快照可读 / 客户端可装配），把能在
请求内确定的错误同步报给客户端；真正的运行锁在后台线程里抢——跨进程占用
（如 CLI 正在跑同一工作目录）在受理后才暴露，失败原因经 SSE / current 呈现
（进度快照 status=failed + 一条 failed 的 run-finished 事件）。

### 7.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| items | string[] | 非必须 | 可空 |
| mode | string | 必须 | full = 全量打未完成的条目；retry = 只打重试列表快照；可选值：full、retry |

**请求体样例**

```json
{
  "items": [
    "string"
  ],
  "mode": "full"
}
```

### 7.4.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| run_id | string | 必须 | 运行 id（.dsf/runs/ 下的目录名） |

**响应数据样例**

```json
{
  "run_id": "string"
}
```

**其他响应**

- `404`：wid / 批次 / 快照不存在（problem+json）
- `409`：批次已停用或工作目录已有跑批在运行（problem+json: batch-inactive / run-occupied）
- `422`：请求参数校验失败

## 7.5 当前运行进度快照

### 7.5.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs/current`

请求方式：`GET`

接口描述：当前运行进度快照（轮询用；SSE 断线重连后的全量刷新同款数据）。

没有进行中的跑批时返回 200 + null（2026-09-21 审计定案 L3/B6）：空闲轮询是
前端的合法问询，报 404 会把日志刷成错误流、把真错误淹掉。

### 7.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 7.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | integer | 必须 | 批次序号（sN 的 N——防止跨批次误读进度） |
| counters | object | 必须 | 计数（planned / attempted / succeeded / failed / skipped）；键值对 |
| current_item | string | 必须 | 可空 |
| error | string | 必须 | 可空 |
| mode | string | 必须 | full \| retry |
| run_id | string | 必须 | 运行 id |
| status | string | 必须 | running \| completed \| interrupted \| failed（failed = 启动失败） |

**响应数据样例**

```json
{
  "batch": 0,
  "counters": {
    "key": 0
  },
  "current_item": "string",
  "error": "string",
  "mode": "string",
  "run_id": "string",
  "status": "string"
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败

## 7.6 按批次回读最近一次磁盘记录

### 7.6.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs/latest`

请求方式：`GET`

接口描述：按批次回读最近一次磁盘记录；尚无运行时返回空摘要。

### 7.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 7.6.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| items_path | string | 必须 | 可空 |
| log_path | string | 必须 | 可空 |
| record | object | 必须 | 磁盘上的一次运行摘要；与当前进程的运行活性分开；可空 |
| \|- batch | integer | 必须 | — |
| \|- counters | object | 必须 | 运行记录中的计数，读取时拒绝负数与隐式类型转换 |
| \|- \|- attempted | integer | 必须 | — |
| \|- \|- failed | integer | 必须 | — |
| \|- \|- planned | integer | 必须 | — |
| \|- \|- skipped | integer | 必须 | — |
| \|- \|- succeeded | integer | 必须 | — |
| \|- dsf_version | string | 必须 | — |
| \|- finished_at | string | 必须 | 可空 |
| \|- mode | string | 必须 | — |
| \|- run_id | string | 必须 | — |
| \|- snapshot | string | 必须 | — |
| \|- started_at | string | 必须 | — |
| \|- status | string | 必须 | — |
| \|- strategy_hash | string | 必须 | — |
| \|- trigger | string | 必须 | — |

**响应数据样例**

```json
{
  "items_path": "string",
  "log_path": "string",
  "record": {
    "batch": 0,
    "counters": {
      "attempted": 0,
      "failed": 0,
      "planned": 0,
      "skipped": 0,
      "succeeded": 0
    },
    "dsf_version": "string",
    "finished_at": "string",
    "mode": "string",
    "run_id": "string",
    "snapshot": "string",
    "started_at": "string",
    "status": "string",
    "strategy_hash": "string",
    "trigger": "string"
  }
}
```

**其他响应**

- `404`：资源不存在
- `422`：请求参数校验失败

## 7.7 请求停止当前跑批

### 7.7.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs/stop`

请求方式：`POST`

接口描述：请求停止当前跑批（协作取消）：`graceful` 等当前条目到安全点，`immediate` 掐断在途生成。

### 7.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| mode | string | 非必须 | graceful＝等当前条目打到安全点再停；immediate＝掐断在途生成（当前条目不记账、不落半截产物，下次续跑重打这一条）；可选值：graceful、immediate；默认："graceful" |

**请求体样例**

```json
{
  "mode": "graceful"
}
```

### 7.7.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：该批次当前没有进行中的跑批（problem+json: run-not-active）
- `422`：请求参数校验失败

## 7.8 SSE 业务事件流

### 7.8.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs/stream`

请求方式：`GET`

接口描述：SSE 业务事件流：run-started → item-updated… → run-finished（收到终态即关流）。

订阅之前已发生的事件不补发（前端断线约定：重连先全量拉条目视图刷新界面）；
事件经线程安全队列从跑批线程转发到流。

### 7.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

### 7.8.3 响应数据

响应状态：`200`

**响应格式**：`text/event-stream`（SSE；契约以 `application/json` 占位声明）

流式响应（SSE），数据按事件流持续返回。

**其他响应**

- `404`：该批次当前没有进行中的跑批（problem+json: run-not-active）
- `422`：请求参数校验失败

## 7.9 指定运行查看日志

### 7.9.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/runs/{run_id}/text`

请求方式：`GET`

接口描述：指定运行查看日志，打开后不因新运行出现而切换文件。

### 7.9.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |
| run_id | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| file | string | 非必须 | 可选值：run.log、items.jsonl；默认："run.log" |

### 7.9.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| path | string | 必须 | — |
| text | string | 必须 | — |

**响应数据样例**

```json
{
  "path": "string",
  "text": "string"
}
```

**其他响应**

- `404`：资源不存在
- `422`：请求参数校验失败
