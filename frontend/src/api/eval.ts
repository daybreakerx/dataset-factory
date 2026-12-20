/**
 * 评测域 API 客户端（工作目录直挂 .dsf/eval/）。
 */

import type { components } from "../api-types.gen";
import { request } from "./client";

export type EvalDimensionPayload = components["schemas"]["EvalDimensionPayload"];
export type EvalConfigPayload = components["schemas"]["EvalConfigPayload"];
export type EvalRunRequest = components["schemas"]["EvalRunRequest"];
export type EvalRunStatusView = components["schemas"]["EvalRunStatusView"];
export type ManualScoreRequest = components["schemas"]["ManualScoreRequest"];
export type ManualScoreView = components["schemas"]["ManualScoreView"];
export type ItemReviewRequest = components["schemas"]["ItemReviewRequest"];
export type ItemReviewView = components["schemas"]["ItemReviewView"];
export type CandidateSummaryView = components["schemas"]["CandidateSummaryView"];
export type ItemDimensionScoreView = components["schemas"]["ItemDimensionScoreView"];
export type ItemPairwiseScoreView = components["schemas"]["ItemPairwiseScoreView"];
export type EvalItemSummaryView = components["schemas"]["EvalItemSummaryView"];
export type EvalSummaryView = components["schemas"]["EvalSummaryView"];
export type EvalClearResultView = components["schemas"]["EvalClearResultView"];

const evalBase = (wid: string) => `/api/workdirs/${encodeURIComponent(wid)}/eval`;

export const evalApi = {
  getEvalConfig: (wid: string) =>
    request<EvalConfigPayload>("GET", `${evalBase(wid)}/config`),

  saveEvalConfig: (wid: string, payload: EvalConfigPayload) =>
    request<EvalConfigPayload>("PUT", `${evalBase(wid)}/config`, payload),

  startEvalRun: (wid: string, payload: EvalRunRequest = { force: false }) =>
    request<EvalRunStatusView>("POST", `${evalBase(wid)}/run`, payload),

  getEvalRun: (wid: string) =>
    request<EvalRunStatusView>("GET", `${evalBase(wid)}/run`),

  stopEvalRun: (wid: string) =>
    request<EvalRunStatusView>("POST", `${evalBase(wid)}/run/stop`),

  getEvalSummary: (wid: string) =>
    request<EvalSummaryView>("GET", `${evalBase(wid)}/summary`),

  putManualScore: (wid: string, payload: ManualScoreRequest) =>
    request<ManualScoreView>("PUT", `${evalBase(wid)}/manual-scores`, payload),

  putItemReview: (wid: string, payload: ItemReviewRequest) =>
    request<ItemReviewView>("PUT", `${evalBase(wid)}/reviews`, payload),

  clearEvalResults: (wid: string, source: "ai" | "human" | "all" = "all") =>
    request<EvalClearResultView>(
      "DELETE",
      `${evalBase(wid)}/results?source=${encodeURIComponent(source)}`,
    ),
};
