/**
 * 左侧栏下半区上下文子列表契约（纯类型，供 app-shell 与 pages 解耦共享）。
 *
 * 位于 lib/ 而非 pages/ 或 app-shell/，满足 dependency-cruiser 的分层规则
 * （壳层不深导 pages/*，底层不导 pages/，零环）。
 */

export interface SidebarSublistItem {
  id: string;
  label: string;
  subtitle?: string;
  active?: boolean;
  bad?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  /** 可选行尾快捷动作（如打标页工作目录的设置齿轮入口）。 */
  action?: {
    label: string;
    onClick: () => void;
  };
}

export interface SidebarSublistSpec {
  title: string;
  newAction?: {
    label: string;
    disabled?: boolean;
    onClick: () => void;
  };
  items: SidebarSublistItem[];
  loading?: boolean;
  error?: string | null;
  emptyText: string;
}

export type SidebarSublistPublisher = (spec: SidebarSublistSpec | null) => void;
