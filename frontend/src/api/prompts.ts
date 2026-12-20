/**
 * 提示词域临时兼容层（PR 1 过渡；PR 2 重构策略页时随旧提示词面板一并移除）。
 */

import { request } from "./client";

export interface PromptInfo {
  id: string;
  name: string;
  description: string;
  body_chars: number;
}

export interface PromptFull {
  id: string;
  name: string;
  description: string;
  body: string;
}

export interface PromptCreated {
  id: string;
}

export interface PromptSaveRequest {
  name?: string;
  description: string;
  body: string;
}

export interface PromptRenameRequest {
  new_name: string;
}

export const promptsApi = {
  /** 列出提示词（PR 1 已移除后端端点，仅保留旧组件编译兼容）。 */
  listPrompts: () => request<PromptInfo[]>("GET", "/api/prompts"),

  createPrompt: (payload: PromptSaveRequest) =>
    request<PromptCreated>("POST", "/api/prompts", payload),

  getPrompt: (pid: string) =>
    request<PromptFull>("GET", `/api/prompts/${encodeURIComponent(pid)}`),

  savePrompt: (pid: string, payload: PromptSaveRequest) =>
    request<void>("PUT", `/api/prompts/${encodeURIComponent(pid)}`, payload),

  renamePrompt: (pid: string, payload: PromptRenameRequest) =>
    request<void>("POST", `/api/prompts/${encodeURIComponent(pid)}/rename`, payload),

  deletePrompt: (pid: string) =>
    request<void>("DELETE", `/api/prompts/${encodeURIComponent(pid)}`),
};
