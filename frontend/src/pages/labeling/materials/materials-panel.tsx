import {
  ArrowLeftIcon,
  ListChecksIcon,
  RefreshCwIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { useEffect, useMemo, useRef } from "react";
import {
  SquareCheckIcon,
  SquareFrameIcon,
  SquareMinusIcon,
} from "../../../components/icons";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Tip } from "../../../components/ui/tooltip";
import { usePersistedState } from "../../../hooks/use-persisted-state";
import { cn } from "../../../lib/utils";
import type { BatchSelection } from "../batching/BatchSelector";
import {
  groupedItems,
  type ItemMap,
  type ItemRow,
  selectionKey,
} from "../runs/items-state";
import { MaterialRow } from "./material-row";

export type MaterialsTab =
  | "all"
  | "done"
  | "failed"
  | "queued"
  | "retry"
  | "missing"
  | "unimported";

const CORE_TABS: readonly { key: MaterialsTab; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "done", label: "已完成" },
  { key: "failed", label: "失败" },
  { key: "queued", label: "待打标" },
];

const EXTRA_TABS: readonly { key: MaterialsTab; label: string }[] = [
  { key: "retry", label: "重试" },
  { key: "missing", label: "缺失" },
  { key: "unimported", label: "未导入" },
];

/** 「全部」视图的展示顺序（去重：每条素材只出现一次，不把重试列表重复展开）。 */
const ALL_ORDER = ["queued", "failed", "done", "missing", "unimported"] as const;

function isMaterialsTab(value: unknown): value is MaterialsTab {
  return (
    value === "all" ||
    value === "done" ||
    value === "failed" ||
    value === "queued" ||
    value === "retry" ||
    value === "missing" ||
    value === "unimported"
  );
}

/** 当前可见列表中可加入重试名单的行（选择态与全选判定的基数，随胶囊与过滤收窄）。 */
function eligibleRows(rows: ItemRow[]): ItemRow[] {
  return rows.filter(
    (row) =>
      (row.status === "done" || row.status === "failed") &&
      row.can_retry &&
      !row.in_retry,
  );
}

/** 素材条目左列：条目头＋搜索＋胶囊切换栏＋平铺滚动列表。 */
export function MaterialsPanel({
  items,
  selection,
  loading,
  loadError,
  saving,
  selectionMode,
  setSelectionMode,
  checked,
  setChecked,
  toggleCheck,
  addSelected,
  removeRetry,
  setRetryRequest,
  selectedItem,
  choose,
  recover,
  repoint,
  requestRemoval,
  onRefresh,
  followResetToken = 0,
  narrow,
  peek,
  backRef,
  onPeekBack,
  onPeekLeave,
}: {
  items: ItemMap;
  selection: BatchSelection | null;
  loading: boolean;
  /** 条目读取失败的固定句（列表槽内一行；操作级失败仍走页面错误条）。 */
  loadError: string;
  saving: boolean;
  selectionMode: boolean;
  setSelectionMode: Dispatch<SetStateAction<boolean>>;
  checked: ReadonlySet<string>;
  setChecked: Dispatch<SetStateAction<ReadonlySet<string>>>;
  toggleCheck: (item: string) => void;
  addSelected: () => Promise<void>;
  removeRetry: (item?: string) => Promise<void>;
  setRetryRequest: Dispatch<SetStateAction<number>>;
  /** 选中位＝「触发源组＋条目」复合键（⑫）：同一条目在重试列表与原分组各占一行，只亮点的那一行。 */
  selectedItem: string | null;
  choose: (row: ItemRow, group: string) => void;
  /** 行内「导入」／「重新导入」：点击直接执行，不经弹窗（2026-10-10 用户裁）。 */
  recover: (row: ItemRow) => void;
  /** 缺失行「重新指定」：来源已失效，开目录选择弹窗选定新来源。 */
  repoint: (name: string) => void;
  requestRemoval: (row: ItemRow) => void;
  /** 手动刷新当前批次条目（如刚向工作目录放入未导入文件后立即重扫）。 */
  onRefresh?: () => void;
  /** 点击「继续跟随」时递增，确保自动跟随条目在「全部」胶囊下立即可见。 */
  followResetToken?: number;
  /** 窄屏展收（hook＝usePeekList，稿 §22）：收起＝整列不出现，暂展＝作浮出层叠在画布上。 */
  narrow: boolean;
  peek: boolean;
  backRef: RefObject<HTMLButtonElement | null>;
  onPeekBack: () => void;
  onPeekLeave: () => void;
}) {
  // 左列筛选词与当前激活胶囊跨重启持久化。
  const [query, setQuery] = usePersistedState<string>("dsf-labeling-query", "");
  const [activeTab, setActiveTab] = usePersistedState<MaterialsTab>(
    "dsf-labeling-tab",
    "all",
    isMaterialsTab,
  );
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => groupedItems(items, query), [items, query]);
  const unfiltered = useMemo(() => groupedItems(items, ""), [items]);
  const searching = query.trim() !== "";

  // 仅在从一个有效批次切换到另一个有效批次时回到「全部」胶囊，首次加载不冲掉持久化胶囊。
  const selectionIdentity = selection
    ? `${selection.workdirId}/${selection.batchId}`
    : "";
  const prevSelectionRef = useRef(selectionIdentity);
  useEffect(() => {
    if (selectionIdentity === "") return;
    if (
      prevSelectionRef.current !== "" &&
      prevSelectionRef.current !== selectionIdentity
    ) {
      setActiveTab("all");
    }
    prevSelectionRef.current = selectionIdentity;
  }, [selectionIdentity, setActiveTab]);

  // 点击「继续跟随」时切回「全部」，保证正在打标的条目一定可见。
  const prevFollowTokenRef = useRef(followResetToken);
  useEffect(() => {
    if (followResetToken !== prevFollowTokenRef.current) {
      prevFollowTokenRef.current = followResetToken;
      setActiveTab("all");
    }
  }, [followResetToken, setActiveTab]);

  // retry_list 新增时自动切到「重试」胶囊，加入重试后无需手动寻找。
  const retryCount = (unfiltered.retry ?? []).length;
  const lastRetryCount = useRef(retryCount);
  useEffect(() => {
    if (retryCount > lastRetryCount.current) {
      setActiveTab("retry");
    }
    lastRetryCount.current = retryCount;
  }, [retryCount, setActiveTab]);

  // 条件胶囊（重试／缺失／未导入）内容清空后自动回到「全部」，避免停留在空列表。
  const activeExtraTotal =
    activeTab === "retry" || activeTab === "missing" || activeTab === "unimported"
      ? (unfiltered[activeTab]?.length ?? 0)
      : null;
  useEffect(() => {
    if (!loading && selection !== null && activeExtraTotal === 0) {
      setActiveTab("all");
    }
  }, [loading, selection, activeExtraTotal, setActiveTab]);

  const allFilteredRows = useMemo(
    () => ALL_ORDER.flatMap((key) => filtered[key] ?? []),
    [filtered],
  );
  const allUnfilteredCount = useMemo(
    () => ALL_ORDER.reduce((sum, key) => sum + (unfiltered[key]?.length ?? 0), 0),
    [unfiltered],
  );

  // 动态胶囊列表：4 枚核心胶囊常驻，其余 3 枚（重试/缺失/未导入）在非空或当前选中时呈现。
  const tabs = useMemo(() => {
    const result: { key: MaterialsTab; label: string; count: number; total: number }[] =
      CORE_TABS.map(({ key, label }) => ({
        key,
        label,
        count: key === "all" ? allFilteredRows.length : (filtered[key]?.length ?? 0),
        total: key === "all" ? allUnfilteredCount : (unfiltered[key]?.length ?? 0),
      }));
    for (const { key, label } of EXTRA_TABS) {
      const total = unfiltered[key]?.length ?? 0;
      if (total > 0 || activeTab === key) {
        result.push({
          key,
          label,
          count: filtered[key]?.length ?? 0,
          total,
        });
      }
    }
    return result;
  }, [activeTab, allFilteredRows.length, allUnfilteredCount, filtered, unfiltered]);

  const activeRows = useMemo(
    () => (activeTab === "all" ? allFilteredRows : (filtered[activeTab] ?? [])),
    [activeTab, allFilteredRows, filtered],
  );

  const activeTabLabel = tabs.find((tab) => tab.key === activeTab)?.label ?? "全部";

  // 选中项变化时（含自动跟随）将对应条目平滑滚动进可视区；jsdom 下 optional chaining 兜底。
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeTab change remounts the selected row so re-scroll it into view.
  useEffect(() => {
    if (selectedItem === null) return;
    const selectedEl = listRef.current?.querySelector<HTMLElement>(
      '[data-selected="true"]',
    );
    selectedEl?.scrollIntoView?.({ block: "nearest" });
  }, [selectedItem, activeTab]);

  // 多选全选范围＝当前激活胶囊下可见的可加入行。
  const visibleEligible = useMemo(
    () => (activeTab === "retry" ? [] : eligibleRows(activeRows)),
    [activeTab, activeRows],
  );
  const selectedEligible = visibleEligible.filter((row) =>
    checked.has(row.item),
  ).length;

  function toggleCheckAll() {
    setChecked((previous) => {
      const next = new Set(previous);
      const clear = selectedEligible === visibleEligible.length;
      for (const row of visibleEligible) {
        if (clear) next.delete(row.item);
        else next.add(row.item);
      }
      return next;
    });
  }

  const allChecked =
    visibleEligible.length > 0 && selectedEligible === visibleEligible.length;
  const halfChecked = selectedEligible > 0 && !allChecked;
  const selectAllLabel = allChecked
    ? "清除全部选择"
    : halfChecked
      ? "全选（部分已选）"
      : "全选";

  const assetUrlFor = (row: ItemRow): string | null =>
    row.media !== "file" &&
    row.status !== "missing" &&
    row.status !== "unimported" &&
    selection !== null
      ? `/api/workdirs/${encodeURIComponent(selection.workdirId)}/items/${encodeURIComponent(row.item)}/asset`
      : null;

  return (
    <aside
      id="lb-itemcol"
      onMouseLeave={peek ? onPeekLeave : undefined}
      className={cn(
        "flex min-h-0 w-(--w-col-left) shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card",
        narrow && !peek && "hidden",
        narrow &&
          peek &&
          "absolute top-0 bottom-6 left-4 z-10 w-[min(var(--w-col-left),calc(100%-32px))] shadow-(--sh-3)",
      )}
      aria-label="素材条目"
    >
      {/* 头行＝§34 .lb-colhead */}
      <div
        className={
          peek
            ? "flex min-h-10 shrink-0 flex-wrap items-baseline gap-2 pt-4 pr-3"
            : "flex min-h-10 shrink-0 flex-wrap items-baseline gap-2 px-4 pt-4 pb-2"
        }
      >
        {peek && (
          <Tip label="收起列表">
            <Button
              ref={backRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="收起列表"
              onClick={onPeekBack}
            >
              <ArrowLeftIcon />
            </Button>
          </Tip>
        )}
        <span className="mr-auto text-t-md font-medium">条目</span>
        {selectionMode ? (
          <>
            {visibleEligible.length > 0 && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={saving || selectedEligible === 0}
                  onClick={() => void addSelected()}
                >
                  {`加入重试(${checked.size})`}
                </Button>
                <Tip label={selectAllLabel}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={selectAllLabel}
                    onClick={toggleCheckAll}
                  >
                    {allChecked ? (
                      <SquareCheckIcon />
                    ) : halfChecked ? (
                      <SquareMinusIcon />
                    ) : (
                      <SquareFrameIcon />
                    )}
                  </Button>
                </Tip>
              </>
            )}
            <Tip label="退出选择">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="退出选择"
                onClick={() => {
                  setSelectionMode(false);
                  setChecked(new Set());
                }}
              >
                <XIcon />
              </Button>
            </Tip>
          </>
        ) : (
          <div className="flex items-center gap-1">
            {onRefresh && (
              <Tip label="刷新列表">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={saving || !selection || loading}
                  aria-label="刷新列表"
                  onClick={onRefresh}
                >
                  <RefreshCwIcon />
                </Button>
              </Tip>
            )}
            <Tip label="选择">
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={saving || !selection || loading}
                aria-label="选择"
                onClick={() => {
                  setSelectionMode(true);
                  setChecked(new Set());
                }}
              >
                <ListChecksIcon />
              </Button>
            </Tip>
          </div>
        )}
      </div>

      {/* 搜索框＝§8 .search 族 */}
      <div className="relative mr-3 mb-2.5 ml-4 shrink-0">
        <SearchIcon className="absolute top-1/2 left-3 size-(--icon-md) -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="搜索条目"
          placeholder="搜索条目"
          className="pl-8"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </div>

      {/* 胶囊切换栏（替代旧手风琴折叠分组） */}
      {!loading && !loadError && selection && (
        <div
          role="tablist"
          aria-label="条目状态筛选"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/60 px-4 pb-2.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            const countText = searching ? `${tab.count}/${tab.total}` : `${tab.count}`;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-t-xs leading-none tabular-nums transition-colors duration-(--dur-1)",
                  active
                    ? "border-n-400/70 bg-muted font-semibold text-text-1"
                    : "border-border/80 bg-muted/40 font-medium text-text-3 hover:border-n-400/50 hover:bg-muted/80 hover:text-text-1",
                )}
              >
                <span>{tab.label}</span>
                <span className={active ? "text-text-2" : "text-text-4"}>
                  {countText}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 重试胶囊专属操作条 */}
      {!loading &&
        !loadError &&
        selection &&
        activeTab === "retry" &&
        activeRows.length > 0 && (
          <div className="flex shrink-0 items-center justify-end gap-1 border-b border-border/60 px-3 py-1.5">
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => void removeRetry()}
            >
              清空名单
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => setRetryRequest((value) => value + 1)}
            >
              {`开始重试(${activeRows.length})`}
            </Button>
          </div>
        )}

      <div
        ref={listRef}
        role="tabpanel"
        aria-label={activeTabLabel}
        className="min-h-0 flex-1 overflow-auto"
        aria-busy={loading}
      >
        {loading && <p className="p-3 text-t-sm text-muted-foreground">正在读取…</p>}
        {!loading && loadError && (
          <p role="alert" className="p-3 text-t-sm text-bad-ink">
            条目读取失败
          </p>
        )}
        {!loading && !loadError && !selection && (
          <p className="px-4 py-3 text-t-sm text-muted-foreground">还没有可用批次</p>
        )}
        {!loading && !loadError && selection && activeRows.length === 0 && (
          <p className="px-4 py-3 text-t-sm text-muted-foreground">
            {searching ? "没有匹配的条目" : `暂无${activeTabLabel}条目`}
          </p>
        )}
        {!loading && !loadError && selection && activeRows.length > 0 && (
          <div className="space-y-0.5 p-2">
            {activeRows.map((row) => {
              const groupKey = activeTab === "all" ? row.status : activeTab;
              const rowKey = selectionKey(groupKey, row);
              return (
                <MaterialRow
                  key={rowKey}
                  row={row}
                  selected={selectedItem === rowKey}
                  onSelect={(picked) => {
                    choose(picked, groupKey);
                    if (narrow && peek) onPeekLeave();
                  }}
                  selectionMode={selectionMode}
                  checked={checked.has(row.item)}
                  onCheck={toggleCheck}
                  retryGroup={activeTab === "retry"}
                  saving={saving}
                  onRemoveRetry={(item) => void removeRetry(item)}
                  onRecover={recover}
                  onRepoint={repoint}
                  onRemoveUnimported={requestRemoval}
                  assetUrl={assetUrlFor(row)}
                />
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
