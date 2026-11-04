# 6. 条目

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 6.1 条目视图

### 6.1.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/items`

请求方式：`GET`

接口描述：条目视图：六个分组一次给全（左列整列的数据源）。

六分组 = 四个互斥状态位（排队中 / 已完成 / 未完成 / 缺失）+ 重试列表（叠加标记，
条目同时留在自己的状态分组里）+ 未导入（工作目录里没登记过的文件）。

### 6.1.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| q | string | 非必须 | 搜索词：按文件名做大小写不敏感的子串匹配；缺省 = 不过滤。过滤后各组计数随之变小（与原型的搜索行为同口径）；默认："" |

### 6.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | integer | 必须 | 批次序号（防把 s2 的视图渲染进 s1 的列表） |
| groups | object | 必须 | 分组键 → 该组的行；键值对 |
| \|- attempt | integer | 非必须 | 可空 |
| \|- can_retry | boolean | 必须 | 能否加入重试列表——False 时界面置灰（排队中无可重试、缺失要先补素材、不可重试失败要先解决格式问题） |
| \|- in_retry | boolean | 必须 | 是否已在重试列表（叠加标记「已排重试」） |
| \|- item | string | 必须 | 条目身份 = 素材主干（不含扩展名） |
| \|- limit | integer | 非必须 | 可空 |
| \|- media | string | 必须 | 媒体形态（界面选图标）；可选值：image、video、file |
| \|- message | string | 非必须 | 可空 |
| \|- name | string | 必须 | 展示用文件名（含扩展名） |
| \|- reason | string | 非必须 | 可空 |
| \|- reason_code | string | 非必须 | 可空 |
| \|- recoverable | boolean | 非必须 | 可空 |
| \|- size | integer | 非必须 | 可空 |
| \|- source | string | 非必须 | 可空 |
| \|- status | string | 必须 | 状态位；可选值：queued、done、failed、missing、unimported |
| query | string | 必须 | 生效的搜索词（空串 = 没过滤） |

**响应数据样例**

```json
{
  "batch": 0,
  "groups": {
    "key": [
      {
        "attempt": 0,
        "can_retry": false,
        "in_retry": false,
        "item": "string",
        "limit": 0,
        "media": "image",
        "message": "string",
        "name": "string",
        "reason": "string",
        "reason_code": "string",
        "recoverable": false,
        "size": 0,
        "source": "string",
        "status": "queued"
      }
    ]
  },
  "query": "string"
}
```

**其他响应**

- `404`：wid 或批次不存在（workdir-not-found / batch-not-found）
- `422`：请求参数校验失败
- `500`：导入记录 / 状态文件 / 运行流水损坏（workdir-metadata-corrupted / run-journal-corrupted）

## 6.2 该批次某条目的产物 txt 正文

### 6.2.1 基本信息

请求路径：`/api/workdirs/{wid}/batches/{sN}/items/{item}/txt`

请求方式：`GET`

接口描述：该批次某条目的产物 txt 正文。

「没有可用产物」统一 404：文件不存在、文件为空 / 全空白、文件读不出三种情况
对用户是同一件事——这一栏没有 caption 可看。空与读不出在条目视图里同样被算作
未完成（产物异常、可重打），两侧一个口径。

### 6.2.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| sN | string | 必须 | — |
| item | string | 必须 | — |

### 6.2.3 响应数据

响应状态：`200`

说明：产物正文（只含 caption 本身，无任何标记或元数据）

**响应格式**：`text/plain`

文本内容。

**其他响应**

- `400`：条目名不合法或解析后越出工作目录（asset-path-invalid）
- `404`：wid / 批次不存在，或该条目没有可用产物（workdir-not-found / batch-not-found / product-not-found）
- `422`：请求参数校验失败
