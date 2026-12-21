import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type BatchItemRecord,
  type BatchWithStats,
  type EndpointItem,
  type EvalConfig,
  type EvalSummary,
  type WorkspaceItem,
  apiClient,
  getWorkspaceMediaUrl,
  parseJson,
} from '../api.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface EvaluationPageProps {
  active?: boolean
  workspace: WorkspaceItem | null
  batches: BatchWithStats[]
  endpoints: EndpointItem[]
  onOpenNewWorkspace: () => void
  onGoToLabeling: (batchId?: string) => void
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

type ReviewTab = 'pending' | 'reviewed' | 'all'

export function EvaluationPage({
  active = true,
  workspace,
  batches,
  endpoints,
  onOpenNewWorkspace,
  onGoToLabeling,
  onToast,
}: EvaluationPageProps) {
  const [summary, setSummary] = useState<EvalSummary | null>(null)
  const [tab, setTab] = useState<ReviewTab>('pending')
  const [runningEval, setRunningEval] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)

  // Config drawer
  const [configOpen, setConfigOpen] = useState(false)
  const [draftConfig, setDraftConfig] = useState<EvalConfig | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)
  const [expandedRubricId, setExpandedRubricId] = useState<string | null>(null)

  // Wide review drawer
  const [selectedRelPath, setSelectedRelPath] = useState<string | null>(null)
  const [itemsByBatch, setItemsByBatch] = useState<
    Record<string, Record<string, { itemId: string; caption: string }>>
  >({})
  const [draftNote, setDraftNote] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const workspaceId = workspace?.id ?? null
  const activeWorkspaceIdRef = useRef<string | null>(workspaceId)
  const wasActiveRef = useRef(active)
  const loadSeqRef = useRef(0)
  const lastSyncedRelPathRef = useRef<string | null>(null)
  activeWorkspaceIdRef.current = workspaceId

  useEffect(() => {
    if (!moreMenuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.menu')) setMoreMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [moreMenuOpen])

  const loadSummary = useCallback(
    async (wsId: string) => {
      const seq = ++loadSeqRef.current
      try {
        const res = await apiClient.workspaces[':id'].eval.$get({ param: { id: wsId } })
        const data = await parseJson<EvalSummary>(res)
        if (activeWorkspaceIdRef.current !== wsId || loadSeqRef.current !== seq) return
        setSummary(data)
      } catch (err) {
        if (activeWorkspaceIdRef.current !== wsId || loadSeqRef.current !== seq) return
        onToast('bad', err instanceof Error ? err.message : '加载评测数据失败')
      }
    },
    [onToast],
  )

  useEffect(() => {
    setSelectedRelPath(null)
    lastSyncedRelPathRef.current = null
    setConfigOpen(false)
    setMoreMenuOpen(false)
    setSummary(null)
    if (!workspaceId) return
    void loadSummary(workspaceId)
  }, [workspaceId, loadSummary])

  // Keep-alive views stay mounted: refresh stale scores whenever this page becomes active again
  useEffect(() => {
    const wasActive = wasActiveRef.current
    wasActiveRef.current = active
    if (active && !wasActive && workspaceId) {
      void loadSummary(workspaceId)
    }
  }, [active, workspaceId, loadSummary])

  const participatingBatchIds = useMemo(
    () => summary?.config.batchIds ?? [],
    [summary?.config.batchIds],
  )

  useEffect(() => {
    if (!active || !selectedRelPath || participatingBatchIds.length === 0) return
    let cancelled = false
    void (async () => {
      const nextMap: Record<string, Record<string, { itemId: string; caption: string }>> = {}
      await Promise.all(
        participatingBatchIds.map(async (bId) => {
          try {
            const res = await apiClient.batches[':id'].items.$get({ param: { id: bId } })
            const data = await parseJson<{ items: BatchItemRecord[] }>(res)
            const map: Record<string, { itemId: string; caption: string }> = {}
            for (const it of data.items) {
              map[it.relPath] = { itemId: it.id, caption: it.caption }
            }
            nextMap[bId] = map
          } catch {
            // ignore missing batch
          }
        }),
      )
      if (!cancelled) setItemsByBatch(nextMap)
    })()
    return () => {
      cancelled = true
    }
  }, [active, selectedRelPath, participatingBatchIds])

  const filteredItems = useMemo(() => {
    if (!summary) return []
    if (tab === 'pending') return summary.items.filter((i) => i.isLowScore && !i.reviewed)
    if (tab === 'reviewed') return summary.items.filter((i) => i.reviewed)
    return summary.items
  }, [summary, tab])

  const selectedIndex = useMemo(
    () => (selectedRelPath ? filteredItems.findIndex((i) => i.relPath === selectedRelPath) : -1),
    [filteredItems, selectedRelPath],
  )
  const selectedRow = selectedIndex >= 0 ? (filteredItems[selectedIndex] ?? null) : null

  useEffect(() => {
    const nextRelPath = selectedRow?.relPath ?? null
    if (nextRelPath !== lastSyncedRelPathRef.current) {
      lastSyncedRelPathRef.current = nextRelPath
      if (selectedRow) setDraftNote(selectedRow.note)
    }
  }, [selectedRow])

  const navReview = useCallback(
    (delta: number) => {
      if (filteredItems.length === 0 || selectedIndex < 0) return
      const next =
        filteredItems[(selectedIndex + delta + filteredItems.length) % filteredItems.length]
      if (next) setSelectedRelPath(next.relPath)
    },
    [filteredItems, selectedIndex],
  )

  useEffect(() => {
    if (!active || (!selectedRelPath && !configOpen)) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping =
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      if (e.key === 'Escape') {
        if (clearOpen) return
        if (configOpen) {
          setConfigOpen(false)
        } else {
          setSelectedRelPath(null)
        }
        return
      }
      if (isTyping || !selectedRelPath) return
      if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowRight') {
        navReview(1)
      } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowLeft') {
        navReview(-1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, selectedRelPath, configOpen, clearOpen, navReview])

  if (!workspace) {
    return (
      <div className="wrap fade">
        <div className="mt-20 text-center">
          <div className="text-[15px] font-medium">还没有关联工作目录</div>
          <div className="muted mt-1.5 text-[13px]">
            关联一个本地素材文件夹并完成打标后，即可在这里进行 3 分制评测。
          </div>
          <button type="button" className="btn btn-pri mt-6" onClick={onOpenNewWorkspace}>
            <Plus className="h-4 w-4" />
            <span>关联本地文件夹</span>
          </button>
        </div>
      </div>
    )
  }

  const enabledDims = (summary?.config.dimensions ?? []).filter((d) => d.enabled)
  const bestBatch = summary?.batches.find((b) => b.batchId === summary.bestBatchId) ?? null
  const weakestDim = enabledDims.find((d) => d.id === summary?.weakestDimId) ?? null
  const judgeEndpoint =
    endpoints.find((e) => e.id === summary?.config.endpointId) ??
    endpoints.find((e) => e.isDefault) ??
    null
  const pendingRows = (summary?.items ?? []).filter((i) => i.isLowScore && !i.reviewed)
  const unscoredCount = summary ? Math.max(0, summary.totalItems - summary.scoredItems) : 0
  const progressPct =
    summary && summary.totalItems > 0
      ? Math.min(100, Math.round((summary.scoredItems / summary.totalItems) * 100))
      : 0

  const openConfigDrawer = () => {
    if (!summary) return
    setDraftConfig(structuredClone(summary.config))
    setExpandedRubricId(null)
    setConfigOpen(true)
  }

  const handleRunEval = async (rescoreAll: boolean) => {
    setMoreMenuOpen(false)
    setRunningEval(true)
    try {
      const res = await apiClient.workspaces[':id'].eval.run.$post({
        param: { id: workspace.id },
        json: { rescoreAll },
      })
      const data = await parseJson<{ scored: number; failed: number; skipped: number }>(res)
      await loadSummary(workspace.id)
      onToast(
        data.failed > 0 ? 'info' : 'ok',
        `评测完成：新增 ${data.scored} 条，跳过 ${data.skipped} 条${data.failed > 0 ? `，失败 ${data.failed} 条` : ''}`,
      )
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '执行评测失败')
    } finally {
      setRunningEval(false)
    }
  }

  const handleClearEval = async () => {
    setClearOpen(false)
    try {
      const res = await apiClient.workspaces[':id'].eval.$delete({ param: { id: workspace.id } })
      await parseJson(res)
      await loadSummary(workspace.id)
      onToast('ok', '评测结果已清空')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '清空评测失败')
    }
  }

  const handleSaveConfig = async () => {
    if (!draftConfig) return
    if (!draftConfig.dimensions.some((d) => d.enabled)) {
      onToast('bad', '至少需要启用一个评分维度')
      return
    }
    setSavingConfig(true)
    try {
      const res = await apiClient.workspaces[':id'].eval.config.$put({
        param: { id: workspace.id },
        json: {
          endpointId: draftConfig.endpointId,
          batchIds: draftConfig.batchIds,
          dimensions: draftConfig.dimensions,
          lowScoreThreshold: draftConfig.lowScoreThreshold,
          flagAnyOnePoint: draftConfig.flagAnyOnePoint,
        },
      })
      await parseJson(res)
      setConfigOpen(false)
      await loadSummary(workspace.id)
      onToast('ok', '设置已保存，新评测会按新设置打分')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '保存评测设置失败')
    } finally {
      setSavingConfig(false)
    }
  }

  const handleAdoptBatch = async (relPath: string, batchId: string) => {
    setSavingReview(true)
    try {
      const res = await apiClient.workspaces[':id'].eval.reviews.$put({
        param: { id: workspace.id },
        json: { relPath, adoptedBatchId: batchId, note: draftNote },
      })
      await parseJson(res)
      await loadSummary(workspace.id)
      onToast('ok', '已设为导出采用版本')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '保存采用版本失败')
    } finally {
      setSavingReview(false)
    }
  }

  const handleMarkReviewedAndNext = async () => {
    if (!selectedRow) return
    setSavingReview(true)
    try {
      const res = await apiClient.workspaces[':id'].eval.reviews.$put({
        param: { id: workspace.id },
        json: {
          relPath: selectedRow.relPath,
          reviewed: true,
          adoptedBatchId: selectedRow.adoptedBatchId,
          note: draftNote,
        },
      })
      await parseJson(res)
      const nextPending = filteredItems.find(
        (i, idx) => idx > selectedIndex && (!i.reviewed || tab !== 'pending'),
      )
      await loadSummary(workspace.id)
      if (nextPending) {
        setSelectedRelPath(nextPending.relPath)
        onToast('ok', '已复查，下一张')
      } else {
        setSelectedRelPath(null)
        onToast('ok', '已复查完成')
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '提交复查失败')
    } finally {
      setSavingReview(false)
    }
  }

  const handleRequeueBatchItem = async (batchId: string, relPath: string) => {
    const entry = itemsByBatch[batchId]?.[relPath]
    if (!entry) {
      onToast('bad', '未找到对应打标记录')
      return
    }
    try {
      const res = await apiClient.batches[':id'].items[':itemId'].requeue.$post({
        param: { id: batchId, itemId: entry.itemId },
      })
      await parseJson(res)
      onToast('ok', '已重新排队，可前往打标页重新生成')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重新排队失败')
    }
  }

  const renderHeader = (primaryAction: React.ReactNode) => (
    <>
      <div className="muted text-[13px]" title={workspace.rootPath}>
        {workspace.name}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <h1 className="flex-1 text-[28px] font-semibold tracking-tight">评测</h1>
        <button
          type="button"
          className="btn btn-text btn-sm"
          disabled={!summary}
          onClick={openConfigDrawer}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>评测设置</span>
        </button>
        <div className="relative">
          <button
            type="button"
            className="btn btn-text btn-sm icon"
            title="更多操作"
            onClick={(e) => {
              e.stopPropagation()
              setMoreMenuOpen((v) => !v)
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {moreMenuOpen && (
            <div className="menu top-9 right-0 min-w-[200px]">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  window.open(
                    `/api/workspaces/${encodeURIComponent(workspace.id)}/eval/report.csv`,
                    '_blank',
                  )
                }}
              >
                <Download className="muted h-4 w-4" />
                <span>导出评测报告 CSV</span>
              </button>
              <button type="button" disabled={runningEval} onClick={() => void handleRunEval(true)}>
                <RefreshCw className="muted h-4 w-4" />
                <span>全部重新评测</span>
              </button>
              <button
                type="button"
                className="!text-[var(--bad)]"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setClearOpen(true)
                }}
              >
                <Trash2 className="h-4 w-4" />
                <span>清空评测结果</span>
              </button>
            </div>
          )}
        </div>
        {primaryAction}
      </div>
    </>
  )

  const batchCount = summary?.batches.length ?? 0
  const tableGridCols = `48px minmax(0,1fr) ${batchCount > 0 ? `repeat(${batchCount}, 76px)` : ''} 20px`

  const primaryCta =
    !summary || summary.scoredItems === 0 ? null : pendingRows.length > 0 ? (
      <button
        type="button"
        className="btn btn-pri"
        onClick={() => setSelectedRelPath(pendingRows[0]?.relPath ?? null)}
      >
        <span>复查 {pendingRows.length} 张低分图片</span>
        <ChevronRight className="h-4 w-4" />
      </button>
    ) : bestBatch ? (
      <button
        type="button"
        className="btn btn-pri"
        onClick={() => {
          onGoToLabeling(bestBatch.batchId)
          onToast('info', `前往打标页导出「${bestBatch.batchName}」`)
        }}
      >
        <Download className="h-4 w-4" />
        <span>用「{bestBatch.batchName}」导出</span>
      </button>
    ) : (
      <button
        type="button"
        className="btn btn-pri"
        disabled={runningEval}
        onClick={() => void handleRunEval(false)}
      >
        <Play className="h-4 w-4" />
        <span>{runningEval ? '评测中…' : '增量评测'}</span>
      </button>
    )

  return (
    <div className="wrap fade">
      {renderHeader(primaryCta)}

      {!summary ? (
        <div className="muted py-20 text-center text-[13.5px]">加载评测数据中…</div>
      ) : summary.batches.length === 0 ? (
        <div className="mt-16 text-center">
          <div className="text-[15px] font-medium">还没有参与评测的批次</div>
          <div className="muted mt-1.5 text-[13px]">
            在「评测设置」里勾选至少一个已完成打标的批次，即可开始 3 分制评测。
          </div>
          <button type="button" className="btn btn-pri mt-6" onClick={openConfigDrawer}>
            打开评测设置
          </button>
        </div>
      ) : summary.scoredItems === 0 ? (
        <div className="mt-16 text-center">
          <div className="text-[15px] font-medium">还没有评测过</div>
          <div className="muted mt-1.5 text-[13px]">
            让裁判模型按 3 分制维度给每张图片的描述打分，快速定位低分与 1 分硬伤。
          </div>
          <div className="mt-6 flex justify-center gap-2">
            <button type="button" className="btn" onClick={openConfigDrawer}>
              先看看评测设置
            </button>
            <button
              type="button"
              className="btn btn-pri"
              disabled={runningEval}
              onClick={() => void handleRunEval(false)}
            >
              {runningEval ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>{runningEval ? '评测中…' : '开始评测'}</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Natural conclusion line */}
          {bestBatch && (
            <div className="mt-3 text-[14px] text-[var(--t2)]">
              「<span className="font-medium text-[var(--t1)]">{bestBatch.batchName}</span>」
              综合得分最高（均分{' '}
              <span className="tnum text-[var(--t1)]">{bestBatch.avgScore.toFixed(2)}</span> /
              3.00，3 分率{' '}
              <span className="tnum text-[var(--t1)]">
                {Math.round(bestBatch.threePointRate * 100)}%
              </span>
              ）
              {weakestDim && (
                <>
                  ；它的短板是
                  <span className="text-[var(--t1)]"> {weakestDim.name}</span>（
                  <span className="tnum">
                    {(bestBatch.dimAverages[weakestDim.id] ?? 0).toFixed(2)}
                  </span>
                  ）
                </>
              )}
              。
            </div>
          )}

          {/* Progress bar row */}
          <div className="mt-4 flex flex-wrap items-center gap-3 text-[13px] text-[var(--t2)]">
            <span className="tnum">
              已评 {summary.scoredItems} / {summary.totalItems} 张
            </span>
            <div className="bar w-40">
              <i style={{ width: `${progressPct}%` }} />
            </div>
            {runningEval ? (
              <span className="muted flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在评测…
              </span>
            ) : unscoredCount > 0 ? (
              <button
                type="button"
                className="text-[var(--acc-ink)] hover:underline"
                onClick={() => void handleRunEval(false)}
              >
                评测剩下的 {unscoredCount} 张
              </button>
            ) : (
              <span className="muted">全部已评</span>
            )}
            {judgeEndpoint && <span className="muted">· 评测模型 {judgeEndpoint.model}</span>}
          </div>

          {/* Borderless tinted score cards (dynamic columns, no hardcoded 3-col break) */}
          <div
            className="mt-7 grid gap-4"
            style={{
              gridTemplateColumns: `repeat(${Math.min(Math.max(summary.batches.length, 1), 3)}, minmax(0, 1fr))`,
            }}
          >
            {summary.batches.map((b) => {
              const isBest = b.batchId === summary.bestBatchId
              return (
                <div
                  key={b.batchId}
                  className={`rounded-2xl p-5 ${
                    isBest ? 'bg-[var(--acc-soft)]' : 'bg-[var(--hover)]'
                  }`}
                >
                  <div
                    className={`flex items-center gap-2 text-[13px] ${
                      isBest ? 'text-[var(--t1)]' : 'text-[var(--t2)]'
                    }`}
                  >
                    <span className="truncate">{b.batchName}</span>
                    {isBest && (
                      <span className="shrink-0 rounded-md bg-[var(--acc)] px-1.5 py-0.5 text-[11px] text-white">
                        最佳
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="tnum text-[36px] font-semibold tracking-tight">
                      {b.avgScore.toFixed(2)}
                    </span>
                    <span className="muted tnum text-[12px]">/ 3.00</span>
                  </div>
                  <div className="muted tnum mt-1 flex items-center gap-3 text-[12px]">
                    <span>3 分率 {Math.round(b.threePointRate * 100)}%</span>
                    {b.onePointCount > 0 && (
                      <span className="text-[var(--bad)]">1 分硬伤 {b.onePointCount}</span>
                    )}
                  </div>

                  <div className="mt-3.5 space-y-2">
                    {enabledDims.map((dim) => {
                      const val = b.dimAverages[dim.id] ?? 0
                      const pct = Math.min(100, Math.round((val / 3) * 100))
                      const isWeak = isBest && dim.id === summary.weakestDimId
                      return (
                        <div
                          key={dim.id}
                          className="grid grid-cols-[64px_1fr_32px] items-center gap-2 text-[12px]"
                        >
                          <span className="muted truncate">{dim.name}</span>
                          <div className="h-1 overflow-hidden rounded-full bg-[var(--hover)]">
                            <div
                              className={`h-full rounded-full ${
                                val < summary.config.lowScoreThreshold
                                  ? 'bg-[var(--bad)]'
                                  : isBest
                                    ? 'bg-[var(--acc)]'
                                    : 'bg-[var(--t3)]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span
                            className={`tnum text-right ${isWeak ? 'text-[var(--t1)]' : 'muted'}`}
                          >
                            {val.toFixed(2)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Review tabs */}
          <div className="tabs mt-12">
            {(
              [
                ['pending', '待复查', summary.pendingReviewCount],
                ['reviewed', '已复查', summary.reviewedCount],
                ['all', '全部', summary.items.length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className={tab === key ? 'on' : ''}
                onClick={() => setTab(key)}
              >
                <span>{label}</span>
                <span className="muted tnum text-[12px]">{count}</span>
              </button>
            ))}
            <div className="flex-1" />
            <span className="muted self-center text-[12px]">
              低于 {summary.config.lowScoreThreshold.toFixed(1)} 分算低分
              {summary.config.flagAnyOnePoint ? ' · 1 分强制复查' : ''}
            </span>
          </div>

          {/* Clean borderless-row table */}
          <div
            className="muted grid gap-4 px-2 pt-4 pb-2 text-[12px]"
            style={{ gridTemplateColumns: tableGridCols }}
          >
            <span />
            <span>图片</span>
            {summary.batches.map((b) => (
              <span key={b.batchId} className="truncate text-right">
                {b.batchName}
              </span>
            ))}
            <span />
          </div>

          <div>
            {filteredItems.length === 0 ? (
              <div className="muted border-t border-[var(--line)] py-14 text-center">
                {tab === 'pending' ? '低分图片都复查完了' : '这里还没有图片'}
              </div>
            ) : (
              filteredItems.map((row) => {
                const adoptedName = row.adoptedBatchId
                  ? summary.batches.find((b) => b.batchId === row.adoptedBatchId)?.batchName
                  : null
                const firstComment =
                  Object.values(row.scoresByBatch).find((s) => s.hasOnePoint && s.comment)
                    ?.comment ||
                  Object.values(row.scoresByBatch).find((s) => s.comment)?.comment ||
                  ''
                return (
                  <button
                    key={row.relPath}
                    type="button"
                    className="grid w-full items-center gap-4 rounded-lg border-t border-[var(--line)] px-2 py-2.5 text-left transition hover:bg-[var(--hover)]"
                    style={{ gridTemplateColumns: tableGridCols }}
                    onClick={() => setSelectedRelPath(row.relPath)}
                  >
                    <img
                      src={getWorkspaceMediaUrl(workspace.id, row.relPath, true)}
                      alt={row.relPath}
                      loading="lazy"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-[13.5px]">
                        <span className="truncate">{row.relPath}</span>
                        {row.reviewed && (
                          <span className="muted inline-flex shrink-0 items-center gap-1 text-[11.5px]">
                            <Check className="h-3 w-3 text-[var(--ok)]" />
                            已复查{adoptedName ? ` · 采用${adoptedName}` : ''}
                          </span>
                        )}
                      </span>
                      <span className="muted block truncate text-[12.5px]">
                        {row.note ||
                          firstComment ||
                          (row.isLowScore ? '待人工复查' : '各版本表现正常')}
                      </span>
                    </span>

                    {summary.batches.map((b) => {
                      const s = row.scoresByBatch[b.batchId]
                      const isBad =
                        (summary.config.flagAnyOnePoint && Boolean(s?.hasOnePoint)) ||
                        (s != null && s.weightedScore < summary.config.lowScoreThreshold)
                      return (
                        <span
                          key={b.batchId}
                          className={`tnum text-right text-[14px] ${
                            isBad ? 'font-semibold text-[var(--bad)]' : 'text-[var(--t2)]'
                          }`}
                        >
                          {s ? s.weightedScore.toFixed(2) : '-'}
                        </span>
                      )
                    })}

                    <ChevronRight className="muted h-4 w-4" />
                  </button>
                )
              })
            )}
          </div>
        </>
      )}

      {/* Wide Review Drawer (v4 layout: sticky left image + right stacked cards) */}
      {selectedRow && summary && (
        <>
          <button
            type="button"
            className="mask border-0 p-0"
            onClick={() => setSelectedRelPath(null)}
            aria-label="关闭"
          />
          <div className="drawer wide">
            <div className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--line)] px-6">
              <span className="truncate font-medium">{selectedRow.relPath}</span>
              {selectedRow.reviewed && (
                <span className="muted ml-2 inline-flex items-center gap-1 text-[12px]">
                  <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
                  已复查
                </span>
              )}
              <div className="flex-1" />
              <span className="muted tnum mr-1 text-[12px]">
                {selectedIndex + 1} / {filteredItems.length}
              </span>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="上一张 (K)"
                onClick={() => navReview(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="下一张 (J)"
                onClick={() => navReview(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="关闭 (Esc)"
                onClick={() => setSelectedRelPath(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-[280px_minmax(0,1fr)] items-start gap-6 overflow-auto p-6">
              <div className="sticky top-0">
                <div className="thumb-box flex aspect-[3/4] items-center justify-center">
                  <img
                    src={getWorkspaceMediaUrl(workspace.id, selectedRow.relPath, false)}
                    alt={selectedRow.relPath}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {summary.batches.map((b) => {
                  const detail = selectedRow.scoresByBatch[b.batchId]
                  const adopted = selectedRow.adoptedBatchId === b.batchId
                  const captionText = itemsByBatch[b.batchId]?.[selectedRow.relPath]?.caption ?? ''
                  const isBad =
                    (summary.config.flagAnyOnePoint && Boolean(detail?.hasOnePoint)) ||
                    (detail != null && detail.weightedScore < summary.config.lowScoreThreshold)
                  return (
                    <div
                      key={b.batchId}
                      className={`rounded-2xl p-4 ${
                        adopted
                          ? 'bg-[var(--acc-soft)] shadow-[inset_0_0_0_1.5px_var(--acc)]'
                          : 'bg-[var(--hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium">{b.batchName}</span>
                        {detail?.hasOnePoint && (
                          <span className="rounded-md bg-[var(--bad-soft)] px-1.5 py-0.5 text-[11px] text-[var(--bad)]">
                            含 1 分硬伤
                          </span>
                        )}
                        <div className="flex-1" />
                        <span
                          className={`tnum text-[22px] font-semibold ${
                            isBad ? 'text-[var(--bad)]' : ''
                          }`}
                        >
                          {detail ? detail.weightedScore.toFixed(2) : '-'}
                        </span>
                      </div>

                      <div className="mt-2 text-[13.5px] leading-[1.8] whitespace-pre-wrap text-[var(--t1)]">
                        {captionText || '（无描述文本）'}
                      </div>

                      {detail && (
                        <div className="muted tnum mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                          {enabledDims.map((dim) => {
                            const dv = detail.dimScores[dim.id]
                            return (
                              <span key={dim.id}>
                                {dim.name}{' '}
                                <span
                                  className={
                                    dv === 1
                                      ? 'font-semibold text-[var(--bad)]'
                                      : dv === 3
                                        ? 'text-[var(--ok)]'
                                        : 'text-[var(--t2)]'
                                  }
                                >
                                  {dv ?? '-'}
                                </span>
                              </span>
                            )
                          })}
                        </div>
                      )}

                      {detail?.comment && (
                        <div className="muted mt-2 text-[12.5px]">评语：{detail.comment}</div>
                      )}

                      <div className="mt-3 flex items-center gap-2">
                        {adopted ? (
                          <span className="inline-flex items-center gap-1 text-[12.5px] text-[var(--acc-ink)]">
                            <Check className="h-3.5 w-3.5" />
                            导出时使用这一版
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={savingReview}
                            onClick={() => void handleAdoptBatch(selectedRow.relPath, b.batchId)}
                          >
                            采用这一版
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-text btn-sm"
                          onClick={() =>
                            void handleRequeueBatchItem(b.batchId, selectedRow.relPath)
                          }
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>重新打标</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="flex h-16 shrink-0 items-center gap-3 border-t border-[var(--line)] px-6">
              <input
                className="inp !h-9 flex-1"
                placeholder="备注（可选），例如：人物服装颜色写错了"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-pri"
                disabled={savingReview}
                onClick={() => void handleMarkReviewedAndNext()}
              >
                <Check className="h-4 w-4" />
                <span>标记已复查，下一张</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Evaluation Config Drawer (v4 style + real 3-point scale & 1-pt toggle) */}
      {configOpen && draftConfig && (
        <>
          <button
            type="button"
            className="mask border-0 p-0"
            onClick={() => setConfigOpen(false)}
            aria-label="关闭"
          />
          <div className="drawer">
            <div className="flex h-14 shrink-0 items-center px-6">
              <span className="flex-1 font-medium">评测设置</span>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                onClick={() => setConfigOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-7 overflow-auto px-6 pb-6">
              <div>
                <label className="label" htmlFor="eval-ep">
                  评测模型
                </label>
                <select
                  id="eval-ep"
                  className="sel"
                  value={draftConfig.endpointId ?? ''}
                  onChange={(e) =>
                    setDraftConfig((c) => (c ? { ...c, endpointId: e.target.value || null } : c))
                  }
                >
                  <option value="">跟随全局默认端点</option>
                  {endpoints.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.name} · {ep.model}
                    </option>
                  ))}
                </select>
                <div className="muted mt-2 text-[12px]">建议用比打标更强的多模态模型来打分。</div>
              </div>

              <div>
                <div className="label">参与评测的批次</div>
                <div className="space-y-1">
                  {batches.map((b) => {
                    const checked = draftConfig.batchIds.includes(b.id)
                    return (
                      <button
                        key={b.id}
                        type="button"
                        className="flex h-10 w-full items-center gap-3 px-1 text-left"
                        onClick={() =>
                          setDraftConfig((c) =>
                            c
                              ? {
                                  ...c,
                                  batchIds: checked
                                    ? c.batchIds.filter((id) => id !== b.id)
                                    : [...c.batchIds, b.id],
                                }
                              : c,
                          )
                        }
                      >
                        <span className={`chk ${checked ? 'on' : ''}`}>
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        <span className="truncate">{b.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <div className="label">评分维度与权重（3 分制：1 / 2 / 3）</div>
                <div className="mt-2 space-y-2.5">
                  {draftConfig.dimensions.map((dim, idx) => {
                    const expanded = expandedRubricId === dim.id
                    return (
                      <div key={dim.id} className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            className="inp !h-9 flex-1"
                            value={dim.name}
                            onChange={(e) =>
                              setDraftConfig((c) => {
                                if (!c) return c
                                const dims = [...c.dimensions]
                                const target = dims[idx]
                                if (target) dims[idx] = { ...target, name: e.target.value }
                                return { ...c, dimensions: dims }
                              })
                            }
                          />
                          <input
                            type="number"
                            step="0.1"
                            min={0.1}
                            max={10}
                            className="inp tnum !h-9 !w-20 text-center"
                            title="权重"
                            value={dim.weight}
                            onChange={(e) =>
                              setDraftConfig((c) => {
                                if (!c) return c
                                const dims = [...c.dimensions]
                                const target = dims[idx]
                                if (target)
                                  dims[idx] = { ...target, weight: Number(e.target.value) || 1 }
                                return { ...c, dimensions: dims }
                              })
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-text btn-sm icon"
                            title="查看 1/2/3 分评分锚点"
                            onClick={() => setExpandedRubricId(expanded ? null : dim.id)}
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition ${expanded ? 'rotate-180' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            className={`switch ${dim.enabled ? 'on' : ''}`}
                            aria-label={`启用维度 ${dim.name}`}
                            onClick={() =>
                              setDraftConfig((c) => {
                                if (!c) return c
                                const dims = [...c.dimensions]
                                const target = dims[idx]
                                if (target) dims[idx] = { ...target, enabled: !target.enabled }
                                return { ...c, dimensions: dims }
                              })
                            }
                          />
                        </div>
                        {expanded && (
                          <div className="muted space-y-1 rounded-xl bg-[var(--hover)] px-3 py-2.5 text-[12px]">
                            <div>1 分：{dim.rubric1}</div>
                            <div>2 分：{dim.rubric2}</div>
                            <div>3 分：{dim.rubric3}</div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div>
                <div className="label">低分线（1.0 - 3.0）</div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.1}
                    value={draftConfig.lowScoreThreshold}
                    className="flex-1 accent-[var(--acc)]"
                    onChange={(e) =>
                      setDraftConfig((c) =>
                        c ? { ...c, lowScoreThreshold: Number(e.target.value) } : c,
                      )
                    }
                  />
                  <span className="tnum w-9 text-right">
                    {draftConfig.lowScoreThreshold.toFixed(1)}
                  </span>
                </div>
                <div className="muted mt-2 text-[12px]">
                  任一版本加权均分低于这个分数，就会进入「待复查」。
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13.5px]">1 分硬伤强制复查</div>
                  <div className="muted mt-0.5 text-[12px]">
                    任一启用维度得 1 分时，即使均分达标也进入待复查。
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${draftConfig.flagAnyOnePoint ? 'on' : ''}`}
                  aria-label="任一维度 1 分强制标待复查"
                  onClick={() =>
                    setDraftConfig((c) => (c ? { ...c, flagAnyOnePoint: !c.flagAnyOnePoint } : c))
                  }
                />
              </div>
            </div>

            <div className="flex h-16 shrink-0 items-center justify-end gap-2 border-t border-[var(--line)] px-6">
              <button type="button" className="btn" onClick={() => setConfigOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-pri"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
              >
                {savingConfig ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={clearOpen}
        title="清空评测结果？"
        description={`会删除「${workspace.name}」的全部评分、复查记录和采用的版本。图片和打标结果不受影响。此操作不可撤销。`}
        confirmLabel="清空"
        danger
        onConfirm={() => void handleClearEval()}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
