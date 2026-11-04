/**
 * 评测域：打分批次配置 CRUD、打分运行控制、人工样本与打分、报告快照（后端 routes_eval）。
 */

import type { components } from "../api-types.gen";

import { request } from "./client";

export type EvalBatchView = components["schemas"]["EvalBatchView"];
export type EvalBatchCreateRequest = components["schemas"]["EvalBatchCreateRequest"];
export type EvalBatchUpdateRequest = components["schemas"]["EvalBatchUpdateRequest"];
export type EvalConfigPayload = components["schemas"]["EvalConfigPayload"];
export type EvalDimensionPayload = components["schemas"]["EvalDimensionPayload"];
export type EvalHumanPayload = components["schemas"]["EvalHumanPayload"];
export type EvalPairwisePayload = components["schemas"]["EvalPairwisePayload"];
export type EvalRunAccepted = components["schemas"]["EvalRunAccepted"];
export type EvalRunStatusView = components["schemas"]["EvalRunStatusView"];
export type EvalSamplesView = components["schemas"]["EvalSamplesView"];
export type ManualScoreRequest = components["schemas"]["ManualScoreRequest"];
export type ManualScoreView = components["schemas"]["ManualScoreView"];
export type EvalReportSummaryView = components["schemas"]["EvalReportSummaryView"];
export type EvalReportCreateRequest = components["schemas"]["EvalReportCreateRequest"];
export type EvalReportView = components["schemas"]["EvalReportView"];

/** eval 资源前缀（wid＋打分批次 eN 的公共段）。 */
const base = (wid: string, batch: string) =>
  `/api/workdirs/${encodeURIComponent(wid)}/eval-batches/${encodeURIComponent(batch)}`;

export const evalApi = {
  /** 打分批次清单（配置全文随视图携带——评测页即改即存的数据源）。 */
  listEvalBatches: (wid: string) =>
    request<EvalBatchView[]>(
      "GET",
      `/api/workdirs/${encodeURIComponent(wid)}/eval-batches`,
    ),

  /** 新建打分批次（201＋Location；配置保存时全量校验）。 */
  createEvalBatch: (wid: string, payload: EvalBatchCreateRequest) =>
    request<EvalBatchView>(
      "POST",
      `/api/workdirs/${encodeURIComponent(wid)}/eval-batches`,
      payload,
    ),

  /** 打分批次详情（配置＋视图）。 */
  getEvalBatch: (wid: string, batch: string) =>
    request<EvalBatchView>("GET", base(wid, batch)),

  /** 改名称／说明／配置——与打标批次「组合不可改」相反，评测配置全量可替换。 */
  patchEvalBatch: (wid: string, batch: string, payload: EvalBatchUpdateRequest) =>
    request<EvalBatchView>("PATCH", base(wid, batch), payload),

  /** 删打分批次（配置、运行记录与报告快照随删；人工打分不随删——不绑配置）。 */
  deleteEvalBatch: (wid: string, batch: string) =>
    request<void>("DELETE", base(wid, batch)),

  /** 发起打分运行（202 受理＋后台线程；同工作目录评测运行互斥 409 eval-run-occupied）。 */
  startEvalRun: (wid: string, batch: string) =>
    request<EvalRunAccepted>("POST", `${base(wid, batch)}/runs`),

  /** 当前运行快照（空闲 200＋null——评测无磁盘 failed 快照回读，与打标侧的有意差异）。 */
  currentEvalRun: (wid: string, batch: string) =>
    request<EvalRunStatusView | null>("GET", `${base(wid, batch)}/runs/current`),

  /** 协作停止（评测停止即协作取消，无两档）。 */
  stopEvalRun: (wid: string, batch: string) =>
    request<void>("POST", `${base(wid, batch)}/runs/stop`),

  /** 最近一次运行的题单＋人工进度（没跑过 run_id=null）。 */
  getEvalSamples: (wid: string, batch: string) =>
    request<EvalSamplesView>("GET", `${base(wid, batch)}/samples`),

  /** 人工打分读取（每键最近一条有效；可按 kind/item/annotator 过滤）。 */
  listManualScores: (
    wid: string,
    batch: string,
    filters?: { kind?: string; item?: string; annotator?: string },
  ) => {
    const parts: string[] = [];
    if (filters?.kind) parts.push(`kind=${encodeURIComponent(filters.kind)}`);
    if (filters?.item) parts.push(`item=${encodeURIComponent(filters.item)}`);
    if (filters?.annotator)
      parts.push(`annotator=${encodeURIComponent(filters.annotator)}`);
    const query = parts.length > 0 ? `?${parts.join("&")}` : "";
    return request<ManualScoreView[]>(
      "GET",
      `${base(wid, batch)}/manual-scores${query}`,
    );
  },

  /** 追加一条人工打分（同键重复提交＝改分；低分缺理由 400 eval-config-invalid）。 */
  putManualScore: (wid: string, batch: string, payload: ManualScoreRequest) =>
    request<ManualScoreView>("PUT", `${base(wid, batch)}/manual-scores`, payload),

  /** 报告快照列表（最新在前）。 */
  listEvalReports: (wid: string, batch: string) =>
    request<EvalReportSummaryView[]>("GET", `${base(wid, batch)}/reports`),

  /** 按运行重出报告（报告失败不推翻已完成的运行；run_id 缺省＝最近一次运行）。 */
  createEvalReport: (
    wid: string,
    batch: string,
    payload: EvalReportCreateRequest = {},
  ) => request<EvalReportView>("POST", `${base(wid, batch)}/reports`, payload),

  /** 单份报告快照（报告损坏 409 eval-report-corrupted 走全局 problem+json 映射——路由 responses 未显式声明该类型）。 */
  getEvalReport: (wid: string, batch: string, rid: string) =>
    request<EvalReportView>(
      "GET",
      `${base(wid, batch)}/reports/${encodeURIComponent(rid)}`,
    ),
};
