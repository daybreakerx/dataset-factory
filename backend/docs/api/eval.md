# 8. 评测（打分批次）

<!-- 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成；请勿手改，接口变化后重新生成。 -->

## 8.1 列出工作目录全部打分批次

### 8.1.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches`

请求方式：`GET`

接口描述：列出工作目录全部打分批次（按序号升序，配置全文随视图携带）。

### 8.1.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

### 8.1.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 打分批次摘要（配置全文随视图携带——评测页即改即存的数据源） |
| \|- config | object | 必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形） |
| \|- \|- benchmark | integer | 非必须 | 可空 |
| \|- \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- \|- dataset_license | string | 非必须 | 可空 |
| \|- \|- dataset_source | string | 非必须 | 可空 |
| \|- \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- \|- limit | integer | 非必须 | 可空 |
| \|- created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| \|- description | string | 必须 | 说明文字 |
| \|- id | string | 必须 | 打分批次标识（eN 形式，如 e1） |
| \|- name | string | 必须 | 显示名 |
| \|- seq | integer | 必须 | 序号（只增不复用，独立于打标批次的 sN 空间） |

**响应数据样例**

```json
[
  {
    "config": {
      "benchmark": 0,
      "candidates": [
        0
      ],
      "dataset_license": "string",
      "dataset_source": "string",
      "dimension_scoring": false,
      "dimensions": [
        {
          "kind": "score5",
          "name": "string"
        }
      ],
      "human": {
        "dimension_manual": false,
        "full": false,
        "pairwise_manual": false,
        "random_count": 0,
        "random_enabled": false,
        "targeted_count": 0,
        "targeted_enabled": false
      },
      "judges": [
        "string"
      ],
      "pairwise": false,
      "pairwise_settings": {
        "dual_order": "full",
        "dual_order_ratio": 0,
        "limit": 0
      }
    },
    "created_at": "string",
    "description": "string",
    "id": "string",
    "name": "string",
    "seq": 0
  }
]
```

**其他响应**

- `422`：请求参数校验失败

## 8.2 新建打分批次

### 8.2.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches`

请求方式：`POST`

接口描述：新建打分批次（保存时全量校验：规则聚合报、引用现查）。

201 + Location 指向新打分批次。

### 8.2.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| config | object | 必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形） |
| \|- benchmark | integer | 非必须 | 可空 |
| \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- dataset_license | string | 非必须 | 可空 |
| \|- dataset_source | string | 非必须 | 可空 |
| \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- limit | integer | 非必须 | 可空 |
| description | string | 非必须 | 说明文字；默认："" |
| name | string | 必须 | 显示名（可改、允许重名） |

**请求体样例**

```json
{
  "config": {
    "benchmark": 0,
    "candidates": [
      0
    ],
    "dataset_license": "string",
    "dataset_source": "string",
    "dimension_scoring": false,
    "dimensions": [
      {
        "kind": "score5",
        "name": "string"
      }
    ],
    "human": {
      "dimension_manual": false,
      "full": false,
      "pairwise_manual": false,
      "random_count": 0,
      "random_enabled": false,
      "targeted_count": 0,
      "targeted_enabled": false
    },
    "judges": [
      "string"
    ],
    "pairwise": false,
    "pairwise_settings": {
      "dual_order": "full",
      "dual_order_ratio": 0,
      "limit": 0
    }
  },
  "description": "",
  "name": "string"
}
```

### 8.2.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| config | object | 必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形） |
| \|- benchmark | integer | 非必须 | 可空 |
| \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- dataset_license | string | 非必须 | 可空 |
| \|- dataset_source | string | 非必须 | 可空 |
| \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- limit | integer | 非必须 | 可空 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 打分批次标识（eN 形式，如 e1） |
| name | string | 必须 | 显示名 |
| seq | integer | 必须 | 序号（只增不复用，独立于打标批次的 sN 空间） |

**响应数据样例**

```json
{
  "config": {
    "benchmark": 0,
    "candidates": [
      0
    ],
    "dataset_license": "string",
    "dataset_source": "string",
    "dimension_scoring": false,
    "dimensions": [
      {
        "kind": "score5",
        "name": "string"
      }
    ],
    "human": {
      "dimension_manual": false,
      "full": false,
      "pairwise_manual": false,
      "random_count": 0,
      "random_enabled": false,
      "targeted_count": 0,
      "targeted_enabled": false
    },
    "judges": [
      "string"
    ],
    "pairwise": false,
    "pairwise_settings": {
      "dual_order": "full",
      "dual_order_ratio": 0,
      "limit": 0
    }
  },
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "seq": 0
}
```

**其他响应**

- `400`：配置规则或引用不合法（problem+json: eval-config-invalid）
- `404`：wid 不存在（workdir-not-found）
- `422`：请求体缺必填字段（FastAPI 校验）

## 8.3 删除打分批次

### 8.3.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}`

请求方式：`DELETE`

接口描述：删除打分批次：配置、该批次的运行记录与报告快照移入可恢复暂存。

人工打分不随删（绑素材 × 批次 × 条目 × 标注者、不绑打分批次配置）；
删前告知内容量由界面负责（列表视图即数据源）。

### 8.3.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.3.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `409`：评测运行占用中（problem+json: eval-run-occupied）
- `422`：请求参数校验失败

## 8.4 按序号查单个打分批次

### 8.4.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}`

请求方式：`GET`

接口描述：按序号查单个打分批次（新建 201 的 Location 指向这里）。

### 8.4.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.4.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| config | object | 必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形） |
| \|- benchmark | integer | 非必须 | 可空 |
| \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- dataset_license | string | 非必须 | 可空 |
| \|- dataset_source | string | 非必须 | 可空 |
| \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- limit | integer | 非必须 | 可空 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 打分批次标识（eN 形式，如 e1） |
| name | string | 必须 | 显示名 |
| seq | integer | 必须 | 序号（只增不复用，独立于打标批次的 sN 空间） |

**响应数据样例**

```json
{
  "config": {
    "benchmark": 0,
    "candidates": [
      0
    ],
    "dataset_license": "string",
    "dataset_source": "string",
    "dimension_scoring": false,
    "dimensions": [
      {
        "kind": "score5",
        "name": "string"
      }
    ],
    "human": {
      "dimension_manual": false,
      "full": false,
      "pairwise_manual": false,
      "random_count": 0,
      "random_enabled": false,
      "targeted_count": 0,
      "targeted_enabled": false
    },
    "judges": [
      "string"
    ],
    "pairwise": false,
    "pairwise_settings": {
      "dual_order": "full",
      "dual_order_ratio": 0,
      "limit": 0
    }
  },
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "seq": 0
}
```

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `409`：配置文件损坏（problem+json: eval-config-corrupted）
- `422`：请求参数校验失败

## 8.5 改名称 / 描述 / 评测配置

### 8.5.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}`

请求方式：`PATCH`

接口描述：改名称 / 描述 / 评测配置（配置全量替换，改了保存重跑即重算）。

配置替换先过域校验（规则＋引用）再动名称——名称与配置分两步落盘，
校验不过时名称也不会被半改。

### 8.5.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| config | object | 非必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形）；可空 |
| \|- benchmark | integer | 非必须 | 可空 |
| \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- dataset_license | string | 非必须 | 可空 |
| \|- dataset_source | string | 非必须 | 可空 |
| \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- limit | integer | 非必须 | 可空 |
| description | string | 非必须 | 可空 |
| name | string | 非必须 | 可空 |

**请求体样例**

```json
{
  "config": {
    "benchmark": 0,
    "candidates": [
      0
    ],
    "dataset_license": "string",
    "dataset_source": "string",
    "dimension_scoring": false,
    "dimensions": [
      {
        "kind": "score5",
        "name": "string"
      }
    ],
    "human": {
      "dimension_manual": false,
      "full": false,
      "pairwise_manual": false,
      "random_count": 0,
      "random_enabled": false,
      "targeted_count": 0,
      "targeted_enabled": false
    },
    "judges": [
      "string"
    ],
    "pairwise": false,
    "pairwise_settings": {
      "dual_order": "full",
      "dual_order_ratio": 0,
      "limit": 0
    }
  },
  "description": "string",
  "name": "string"
}
```

### 8.5.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| config | object | 必须 | 打分批次的评测配置（与 .dsf/eval/e<N>/config.json 同形） |
| \|- benchmark | integer | 非必须 | 可空 |
| \|- candidates | integer[] | 必须 | 被测批次序号清单（sN 的 N，≥1、不重复） |
| \|- dataset_license | string | 非必须 | 可空 |
| \|- dataset_source | string | 非必须 | 可空 |
| \|- dimension_scoring | boolean | 必须 | 维度评分模式（单点 rubric 绝对分） |
| \|- dimensions | object[] | 必须 | 维度清单（开了维度评分才非空）；schema 由它运行时派生 |
| \|- \|- kind | string | 必须 | 刻度：score5 = 五档评分（1–5）；binary = 是非判断（无幻觉：有／无）；可选值：score5、binary |
| \|- \|- name | string | 必须 | 维度名（如 场景描述 / 画面风格 / 无幻觉） |
| \|- human | object | 必须 | 人工介入设置：通道管「哪些题」、活动管「在这些题上做什么」 |
| \|- \|- dimension_manual | boolean | 必须 | 维度人工（随维度评分模式显隐） |
| \|- \|- full | boolean | 必须 | 全量通道（与随机抽检／定向筛查互斥） |
| \|- \|- pairwise_manual | boolean | 必须 | 对比人工（随对比排名模式显隐） |
| \|- \|- random_count | integer | 非必须 | 可空 |
| \|- \|- random_enabled | boolean | 必须 | 随机抽检通道开关（量裁判准不准，出 κ／一致率） |
| \|- \|- targeted_count | integer | 非必须 | 可空 |
| \|- \|- targeted_enabled | boolean | 必须 | 定向筛查通道开关（捞坏条目，出查准率与 badcase 清单） |
| \|- judges | string[] | 必须 | 裁判策略库 ID 清单（多裁判 = 多条） |
| \|- pairwise | boolean | 必须 | 对比排名模式（pairwise 整体比） |
| \|- pairwise_settings | object | 非必须 | 对比排名设置：双序策略、抽验比例与子采样上限；可空 |
| \|- \|- dual_order | string | 必须 | 双序策略：full = 全量双序（默认）；sampled = 随机抽验双序；none = 不双序·单序随机左右；可选值：full、sampled、none |
| \|- \|- dual_order_ratio | integer | 非必须 | 可空 |
| \|- \|- limit | integer | 非必须 | 可空 |
| created_at | string | 必须 | 创建时刻（UTC ISO 8601） |
| description | string | 必须 | 说明文字 |
| id | string | 必须 | 打分批次标识（eN 形式，如 e1） |
| name | string | 必须 | 显示名 |
| seq | integer | 必须 | 序号（只增不复用，独立于打标批次的 sN 空间） |

**响应数据样例**

```json
{
  "config": {
    "benchmark": 0,
    "candidates": [
      0
    ],
    "dataset_license": "string",
    "dataset_source": "string",
    "dimension_scoring": false,
    "dimensions": [
      {
        "kind": "score5",
        "name": "string"
      }
    ],
    "human": {
      "dimension_manual": false,
      "full": false,
      "pairwise_manual": false,
      "random_count": 0,
      "random_enabled": false,
      "targeted_count": 0,
      "targeted_enabled": false
    },
    "judges": [
      "string"
    ],
    "pairwise": false,
    "pairwise_settings": {
      "dual_order": "full",
      "dual_order_ratio": 0,
      "limit": 0
    }
  },
  "created_at": "string",
  "description": "string",
  "id": "string",
  "name": "string",
  "seq": 0
}
```

**其他响应**

- `400`：配置规则或引用不合法（problem+json: eval-config-invalid）
- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `409`：配置文件损坏（problem+json: eval-config-corrupted）
- `422`：请求体空补丁或含未声明字段（extra=forbid）

## 8.6 读当前有效的人工打分

### 8.6.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/manual-scores`

请求方式：`GET`

接口描述：读当前有效的人工打分（每键最近一条；按 kind / item / annotator 过滤）。

### 8.6.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

**查询参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| kind | string | 非必须 | — |
| item | string | 非必须 | — |
| annotator | string | 非必须 | — |

### 8.6.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 一条人工打分记录（追加后回读的现状） |
| \|- a_batch | integer | 非必须 | 可空 |
| \|- annotator | string | 必须 | 标注者标识 |
| \|- b_batch | integer | 非必须 | 可空 |
| \|- batch | integer | 非必须 | 可空 |
| \|- item | string | 必须 | 素材主干 |
| \|- kind | string | 必须 | dimension / pair |
| \|- reason | string | 非必须 | 可空 |
| \|- recorded_at | string | 必须 | 记录时刻（UTC ISO 8601） |
| \|- scores | object | 非必须 | 可空；键值对 |
| \|- winner | string | 非必须 | 可空 |

**响应数据样例**

```json
[
  {
    "a_batch": 0,
    "annotator": "string",
    "b_batch": 0,
    "batch": 0,
    "item": "string",
    "kind": "string",
    "reason": "string",
    "recorded_at": "string",
    "scores": {
      "key": 0
    },
    "winner": "string"
  }
]
```

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `422`：请求参数校验失败

## 8.7 追加一条人工打分

### 8.7.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/manual-scores`

请求方式：`PUT`

接口描述：追加一条人工打分（改分＝再提交一条，读取按每键最近一条）。

人工数据不绑打分批次配置（删打分批次不随删）；路径挂在打分批次下只是
页面作用域。低分（五档 ≤2）理由必填。

### 8.7.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| a_batch | integer | 非必须 | 可空 |
| annotator | string | 必须 | 标注者标识（本地身份，匿名给个标识即可） |
| b_batch | integer | 非必须 | 可空 |
| batch | integer | 非必须 | 可空 |
| item | string | 必须 | 素材主干 |
| kind | string | 必须 | dimension = 候选 caption 的维度打分；pair = 一对候选的对比判定；可选值：dimension、pair |
| reason | string | 非必须 | 可空 |
| scores | object | 非必须 | 可空；键值对 |
| winner | string | 非必须 | 可空 |

**请求体样例**

```json
{
  "a_batch": 0,
  "annotator": "string",
  "b_batch": 0,
  "batch": 0,
  "item": "string",
  "kind": "dimension",
  "reason": "string",
  "scores": {
    "key": 0
  },
  "winner": "string"
}
```

### 8.7.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| a_batch | integer | 非必须 | 可空 |
| annotator | string | 必须 | 标注者标识 |
| b_batch | integer | 非必须 | 可空 |
| batch | integer | 非必须 | 可空 |
| item | string | 必须 | 素材主干 |
| kind | string | 必须 | dimension / pair |
| reason | string | 非必须 | 可空 |
| recorded_at | string | 必须 | 记录时刻（UTC ISO 8601） |
| scores | object | 非必须 | 可空；键值对 |
| winner | string | 非必须 | 可空 |

**响应数据样例**

```json
{
  "a_batch": 0,
  "annotator": "string",
  "b_batch": 0,
  "batch": 0,
  "item": "string",
  "kind": "string",
  "reason": "string",
  "recorded_at": "string",
  "scores": {
    "key": 0
  },
  "winner": "string"
}
```

**其他响应**

- `400`：打分记录规则不过（problem+json: eval-config-invalid）
- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `422`：请求参数校验失败

## 8.8 报告快照列表

### 8.8.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/reports`

请求方式：`GET`

接口描述：报告快照列表（最新在前）。

### 8.8.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.8.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| （元素） | object | 必须 | 报告快照摘要（列表行） |
| \|- generated_at | string | 必须 | 生成时刻（UTC ISO 8601） |
| \|- report_id | string | 必须 | 报告标识（＝运行标识，一运行一报告） |
| \|- run_id | string | 必须 | 运行标识 |
| \|- status | string | 必须 | 可空 |

**响应数据样例**

```json
[
  {
    "generated_at": "string",
    "report_id": "string",
    "run_id": "string",
    "status": "string"
  }
]
```

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `422`：请求参数校验失败

## 8.9 从一次运行聚合报告快照

### 8.9.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/reports`

请求方式：`POST`

接口描述：从一次运行聚合报告快照（缺省＝最近一次运行；重出同 run_id 即覆盖）。

### 8.9.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

**请求体格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| run_id | string | 非必须 | 可空 |

**请求体样例**

```json
{
  "run_id": "string"
}
```

### 8.9.3 响应数据

响应状态：`201`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 必须 | 打分批次标识（eN） |
| counters | object | 非必须 | 可空；键值对 |
| generated_at | string | 必须 | 生成时刻 |
| layers | object | 必须 | 五层：ranking / dimensions / trust / badcase / reproducibility |
| report_id | string | 必须 | 报告标识 |
| run_id | string | 必须 | 运行标识 |
| status | string | 必须 | 可空 |

**响应数据样例**

```json
{
  "batch": "string",
  "counters": {
    "key": 0
  },
  "generated_at": "string",
  "layers": {},
  "report_id": "string",
  "run_id": "string",
  "status": "string"
}
```

**其他响应**

- `404`：wid / 打分批次 / 运行不存在（workdir-not-found / eval-batch-not-found / eval-run-not-found）
- `422`：运行不属于该打分批次（problem+json: eval-report-mismatch）

## 8.10 读一份报告快照全文

### 8.10.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/reports/{rid}`

请求方式：`GET`

接口描述：读一份报告快照全文（历史报告可回看、读数可复现）。

### 8.10.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |
| rid | string | 必须 | — |

### 8.10.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 必须 | 打分批次标识（eN） |
| counters | object | 非必须 | 可空；键值对 |
| generated_at | string | 必须 | 生成时刻 |
| layers | object | 必须 | 五层：ranking / dimensions / trust / badcase / reproducibility |
| report_id | string | 必须 | 报告标识 |
| run_id | string | 必须 | 运行标识 |
| status | string | 必须 | 可空 |

**响应数据样例**

```json
{
  "batch": "string",
  "counters": {
    "key": 0
  },
  "generated_at": "string",
  "layers": {},
  "report_id": "string",
  "run_id": "string",
  "status": "string"
}
```

**其他响应**

- `404`：wid / 打分批次 / 报告不存在（workdir-not-found / eval-batch-not-found / eval-report-not-found）
- `422`：请求参数校验失败

## 8.11 受理一次打分运行

### 8.11.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/runs`

请求方式：`POST`

接口描述：受理一次打分运行：同步预检 + 登记注册表 + 后台线程执行，202 立即返回。

预检（批次与配置可读、裁判引用现查）在受理之前完成，把能在请求内确定的
错误同步报给客户端；跨进程的 eval 运行锁占用在后台线程抢锁时才暴露，经
SSE / current 呈现（status=failed + 一条 failed 的 run-finished 事件）。

### 8.11.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.11.3 响应数据

响应状态：`202`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| run_id | string | 必须 | 运行标识（.dsf/eval/runs/ 下的目录名） |

**响应数据样例**

```json
{
  "run_id": "string"
}
```

**其他响应**

- `400`：裁判引用不成立（problem+json: eval-config-invalid）
- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `409`：该工作目录已有打分（评测）运行（problem+json: eval-run-occupied）
- `422`：请求参数校验失败

## 8.12 当前打分运行进度快照

### 8.12.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/runs/current`

请求方式：`GET`

接口描述：当前打分运行进度快照（轮询用）；空闲时返回 200 + null（空闲轮询合法）。

### 8.12.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.12.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| batch | string | 必须 | 打分批次标识（eN） |
| counters | object | 必须 | 计划 / 已尝试 / 成功 / 失败 / 跳过 计数；键值对 |
| error | string | 非必须 | 可空 |
| run_id | string | 必须 | 运行标识 |
| status | string | 必须 | running / completed / interrupted / failed |

**响应数据样例**

```json
{
  "batch": "string",
  "counters": {
    "key": 0
  },
  "error": "string",
  "run_id": "string",
  "status": "string"
}
```

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `422`：请求参数校验失败

## 8.13 请求停止当前打分运行

### 8.13.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/runs/stop`

请求方式：`POST`

接口描述：请求停止当前打分运行（协作取消：当前调用在安全点停下）。

### 8.13.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.13.3 响应数据

响应状态：`204`

无响应体。

**其他响应**

- `404`：该打分批次当前没有进行中的打分运行（problem+json: eval-run-not-active）
- `422`：请求参数校验失败

## 8.14 SSE 业务事件流

### 8.14.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/runs/stream`

请求方式：`GET`

接口描述：SSE 业务事件流：run-started → item-updated… → run-finished（终态即关流）。

### 8.14.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.14.3 响应数据

响应状态：`200`

**响应格式**：`text/event-stream`（SSE；契约以 `application/json` 占位声明）

流式响应（SSE），数据按事件流持续返回。

**其他响应**

- `404`：该打分批次当前没有进行中的打分运行（problem+json: eval-run-not-active）
- `422`：请求参数校验失败

## 8.15 最近一次运行的题单

### 8.15.1 基本信息

请求路径：`/api/workdirs/{wid}/eval-batches/{eN}/samples`

请求方式：`GET`

接口描述：最近一次运行的题单（随机抽检／定向筛查）＋人工进度（按素材主干汇总）。

没有运行过时 run_id 为 null、两份题单为空——页面据此引导先跑一次打分。

### 8.15.2 请求参数

**路径参数**

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| wid | string | 必须 | — |
| eN | string | 必须 | — |

### 8.15.3 响应数据

响应状态：`200`

**响应格式**：`application/json`

| 参数名 | 类型 | 是否必须 | 备注 |
| --- | --- | --- | --- |
| progress | object | 必须 | 素材主干 → {dimension, pair}：是否已有对应人工打分；键值对 |
| random | string[] | 必须 | 随机抽检题单（素材主干，含定向并集视图） |
| run_id | string | 非必须 | 可空 |
| targeted | object | 非必须 | 可空 |

**响应数据样例**

```json
{
  "progress": {
    "key": {
      "key": false
    }
  },
  "random": [
    "string"
  ],
  "run_id": "string",
  "targeted": {}
}
```

**其他响应**

- `404`：wid 或打分批次不存在（workdir-not-found / eval-batch-not-found）
- `422`：请求参数校验失败
