import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Play,
  RefreshCw,
  Sliders,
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
  workspace: WorkspaceItem | null
  batches: BatchWithStats[]
  endpoints: EndpointItem[]
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

type ReviewTab = 'pending' | 'reviewed' | 'all'

export function EvaluationPage({ workspace, batches, endpoints, onToast }: EvaluationPageProps) {
  const [summary, setSummary] = useState<EvalSummary | null>(null)
  const [tab, setTab] = useState<ReviewTab>('pending')
  const [runningEval, setRunningEval] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)

  // Config drawer
  const [configOpen, setConfigOpen] = useState(false)
  const [draftConfig, setDraftConfig] = useState<EvalConfig | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)

  // Comparison review drawer
  const [selectedRelPath, setSelectedRelPath] = useState<string | null>(null)
  const [captionsByBatch, setCaptionsByBatch] = useState<Record<string, Record<string, string>>>({})
  const [draftNote, setDraftNote] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const workspaceId = workspace?.id ?? null
  const activeWorkspaceIdRef = useRef<string | null>(workspaceId)
  const loadSeqRef = useRef(0)
  const lastSyncedRelPathRef = useRef<string | null>(null)
  activeWorkspaceIdRef.current = workspaceId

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
    setSummary(null)
    if (!workspaceId) {
      return
    }
    void loadSummary(workspaceId)
  }, [workspaceId, loadSummary])

  // Load captions for participating batches when opening the review drawer
  const participatingBatchIds = useMemo(
    () => summary?.config.batchIds ?? [],
    [summary?.config.batchIds],
  )

  useEffect(() => {
    if (!selectedRelPath || participatingBatchIds.length === 0) return
    let cancelled = false
    void (async () => {
      const nextMap: Record<string, Record<string, string>> = {}
      await Promise.all(
        participatingBatchIds.map(async (bId) => {
          try {
            const res = await apiClient.batches[':id'].items.$get({ param: { id: bId } })
            const data = await parseJson<{ items: BatchItemRecord[] }>(res)
            const map: Record<string, string> = {}
            for (const it of data.items) map[it.relPath] = it.caption
            nextMap[bId] = map
          } catch {
            // ignore missing batch
          }
        }),
      )
      if (!cancelled) setCaptionsByBatch(nextMap)
    })()
    return () => {
      cancelled = true
    }
  }, [selectedRelPath, participatingBatchIds])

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

  useEffect(() => {
    if (!selectedRelPath) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping =
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      if (e.key === 'Escape') {
        if (clearOpen || configOpen) return
        setSelectedRelPath(null)
        return
      }
      if (isTyping) return
      if (e.key === 'j' || e.key === 'J') {
        const next = filteredItems[selectedIndex + 1]
        if (next) setSelectedRelPath(next.relPath)
      } else if (e.key === 'k' || e.key === 'K') {
        const prev = filteredItems[selectedIndex - 1]
        if (prev) setSelectedRelPath(prev.relPath)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedRelPath, selectedIndex, filteredItems, clearOpen, configOpen])

  if (!workspace) {
    return (
      <div
        className="flex h-full items-center justify-center p-8 text-sm"
        style={{ color: 'var(--t3)' }}
      >
        请先在左侧选择一个工作区进行 3 分制评测。
      </div>
    )
  }

  const enabledDims = (summary?.config.dimensions ?? []).filter((d) => d.enabled)
  const bestBatch = summary?.batches.find((b) => b.batchId === summary.bestBatchId) ?? null
  const weakestDim = enabledDims.find((d) => d.id === summary?.weakestDimId) ?? null

  const handleRunEval = async (rescoreAll: boolean) => {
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
        `评测完成：新增 ${data.scored} 条，跳过 ${data.skipped} 条，失败 ${data.failed} 条`,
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
      onToast('ok', '已清空评测结果')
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
      onToast('ok', '已保存 3 分制评测设置')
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
      onToast('bad', err instanceof Error ? err.message : '采纳版本失败')
    } finally {
      setSavingReview(false)
    }
  }

  const handleMarkReviewedAndNext = async () => {
    if (!selectedRow) return
    const nextCandidate = filteredItems[selectedIndex + 1]?.relPath ?? null
    setSavingReview(true)
    try {
      const res = await apiClient.workspaces[':id'].eval.reviews.$put({
        param: { id: workspace.id },
        json: {
          relPath: selectedRow.relPath,
          reviewed: true,
          note: draftNote,
        },
      })
      await parseJson(res)
      await loadSummary(workspace.id)
      setSelectedRelPath(nextCandidate)
      onToast('ok', '已标记为已复查')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '保存复查状态失败')
    } finally {
      setSavingReview(false)
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <header
        className="flex h-13 shrink-0 items-center justify-between gap-3 px-5"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <div className="flex items-center gap-3">
          <h1 className="text-[15px] font-semibold" style={{ color: 'var(--t1)' }}>
            {workspace.name} · 3 分制质检评测
          </h1>
          {summary && (
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px]"
              style={{
                background: 'var(--surface)',
                color: 'var(--t2)',
                border: '1px solid var(--line)',
              }}
            >
              已评 {summary.scoredItems} / {summary.totalItems}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="df-btn !py-1.5 text-xs"
            onClick={() => {
              if (summary) {
                setDraftConfig(structuredClone(summary.config))
                setConfigOpen(true)
              }
            }}
          >
            <Sliders size={13} />
            评测设置
          </button>
          <button
            type="button"
            className="df-btn !py-1.5 text-xs"
            disabled={runningEval}
            onClick={() => void handleRunEval(true)}
          >
            <RefreshCw size={13} />
            全部重评
          </button>
          <button
            type="button"
            className="df-btn df-btn-primary !py-1.5 text-xs"
            disabled={runningEval}
            onClick={() => void handleRunEval(false)}
          >
            <Play size={13} />
            {runningEval ? '评测中...' : '增量评测'}
          </button>
          <button
            type="button"
            className="df-btn df-btn-ghost !p-1.5"
            title="导出 CSV 报告"
            onClick={() =>
              window.open(
                `/api/workspaces/${encodeURIComponent(workspace.id)}/eval/report.csv`,
                '_blank',
              )
            }
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            className="df-btn df-btn-ghost !p-1.5"
            title="清空评测结果"
            onClick={() => setClearOpen(true)}
          >
            <Trash2 size={14} style={{ color: 'var(--bad)' }} />
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        {/* Top Conclusion Banner */}
        {summary && (bestBatch || weakestDim) && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs"
            style={{ background: 'var(--acc-soft)', border: '1px solid var(--acc)' }}
          >
            <div className="flex flex-wrap items-center gap-4">
              {bestBatch && (
                <span
                  className="flex items-center gap-1.5 font-medium"
                  style={{ color: 'var(--t1)' }}
                >
                  <Award size={15} style={{ color: 'var(--acc-ink)' }} />
                  最佳批次：<strong>{bestBatch.batchName}</strong>（均分{' '}
                  {bestBatch.avgScore.toFixed(2)} / 3.00，3 分率{' '}
                  {Math.round(bestBatch.threePointRate * 100)}%）
                </span>
              )}
              {weakestDim && (
                <span style={{ color: 'var(--t2)' }}>
                  主要短板维度：<strong style={{ color: 'var(--warn)' }}>{weakestDim.name}</strong>
                </span>
              )}
            </div>
            <span style={{ color: 'var(--t2)' }}>
              低分线 &lt; {summary.config.lowScoreThreshold.toFixed(1)}
              {summary.config.flagAnyOnePoint ? ' · 已启用 1 分硬标复查' : ''}
            </span>
          </div>
        )}

        {/* 3-Point Strategy Score Cards */}
        {summary && summary.batches.length > 0 && (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {summary.batches.map((b) => {
              const isBest = b.batchId === summary.bestBatchId
              return (
                <div
                  key={b.batchId}
                  className="rounded-xl p-4"
                  style={{
                    background: 'var(--surface)',
                    border: `1px solid ${isBest ? 'var(--acc)' : 'var(--line)'}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{b.batchName}</span>
                    {isBest && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{ background: 'var(--acc-soft)', color: 'var(--acc-ink)' }}
                      >
                        领先
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-bold" style={{ color: 'var(--t1)' }}>
                      {b.avgScore.toFixed(2)}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--t3)' }}>
                      / 3.00 · 已评 {b.scoredCount} 张
                    </span>
                  </div>
                  <div
                    className="mt-1.5 flex items-center gap-3 text-[11px]"
                    style={{ color: 'var(--t2)' }}
                  >
                    <span>3 分率 {Math.round(b.threePointRate * 100)}%</span>
                    {b.onePointCount > 0 && (
                      <span style={{ color: 'var(--bad)' }}>1 分硬伤 {b.onePointCount} 次</span>
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5">
                    {enabledDims.map((dim) => {
                      const val = b.dimAverages[dim.id] ?? 0
                      const pct = Math.min(100, Math.round((val / 3) * 100))
                      return (
                        <div key={dim.id} className="flex items-center gap-2 text-[11px]">
                          <span className="w-16 shrink-0 truncate" style={{ color: 'var(--t2)' }}>
                            {dim.name}
                          </span>
                          <div
                            className="h-1.5 flex-1 overflow-hidden rounded-full"
                            style={{ background: 'var(--raise)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                background:
                                  val < 2 ? 'var(--bad)' : val >= 2.6 ? 'var(--ok)' : 'var(--acc)',
                              }}
                            />
                          </div>
                          <span className="w-8 text-right font-mono" style={{ color: 'var(--t1)' }}>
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
        )}

        {/* Review Queue Tabs & List */}
        {summary && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              {(
                [
                  { id: 'pending', label: `待复查 (${summary.pendingReviewCount})` },
                  { id: 'reviewed', label: `已复查 (${summary.reviewedCount})` },
                  { id: 'all', label: `全部 (${summary.items.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className="rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    background: tab === t.id ? 'var(--acc-soft)' : 'var(--surface)',
                    color: tab === t.id ? 'var(--acc-ink)' : 'var(--t2)',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {filteredItems.length === 0 ? (
              <div
                className="rounded-xl p-8 text-center text-sm"
                style={{
                  background: 'var(--surface)',
                  color: 'var(--t3)',
                  border: '1px solid var(--line)',
                }}
              >
                {summary.scoredItems === 0
                  ? '尚未运行评测，请点击右上角「增量评测」开始 3 分制打分。'
                  : '当前列表为空。'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredItems.map((row) => (
                  <button
                    key={row.relPath}
                    type="button"
                    onClick={() => setSelectedRelPath(row.relPath)}
                    className="flex w-full items-center justify-between gap-4 rounded-xl p-3 text-left transition-colors"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <img
                        src={getWorkspaceMediaUrl(workspace.id, row.relPath, true)}
                        alt={row.relPath}
                        loading="lazy"
                        className="h-12 w-12 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{row.relPath}</span>
                          {row.isLowScore && !row.reviewed && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px]"
                              style={{ background: 'var(--bad-soft)', color: 'var(--bad)' }}
                            >
                              需复查
                            </span>
                          )}
                          {row.reviewed && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                              style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}
                            >
                              <CheckCircle2 size={10} />
                              已复查
                            </span>
                          )}
                        </div>
                        {row.note && (
                          <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--t3)' }}>
                            备注：{row.note}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {summary.batches.map((b) => {
                        const score = row.scoresByBatch[b.batchId]
                        const adopted = row.adoptedBatchId === b.batchId
                        return (
                          <div
                            key={b.batchId}
                            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs"
                            style={{
                              background: adopted ? 'var(--acc-soft)' : 'var(--raise)',
                              border: `1px solid ${
                                score?.hasOnePoint
                                  ? 'var(--bad)'
                                  : adopted
                                    ? 'var(--acc)'
                                    : 'var(--line)'
                              }`,
                            }}
                          >
                            <span className="max-w-[90px] truncate" style={{ color: 'var(--t2)' }}>
                              {b.batchName}
                            </span>
                            <strong
                              style={{
                                color: !score
                                  ? 'var(--t3)'
                                  : score.hasOnePoint ||
                                      score.weightedScore < summary.config.lowScoreThreshold
                                    ? 'var(--bad)'
                                    : 'var(--t1)',
                              }}
                            >
                              {score ? score.weightedScore.toFixed(2) : '-'}
                            </strong>
                            {adopted && <Check size={12} style={{ color: 'var(--acc-ink)' }} />}
                          </div>
                        )
                      })}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Wide 3-Strategy Comparison Review Drawer */}
      {selectedRow && summary && (
        <div
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-4xl flex-col shadow-2xl"
          style={{ background: 'var(--raise)', borderLeft: '1px solid var(--line-2)' }}
        >
          <div
            className="flex h-13 shrink-0 items-center justify-between px-5"
            style={{ borderBottom: '1px solid var(--line)' }}
          >
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-semibold">{selectedRow.relPath}</span>
              <span className="text-xs" style={{ color: 'var(--t3)' }}>
                {selectedIndex + 1} / {filteredItems.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                disabled={selectedIndex <= 0}
                onClick={() => {
                  const prev = filteredItems[selectedIndex - 1]
                  if (prev) setSelectedRelPath(prev.relPath)
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                disabled={selectedIndex >= filteredItems.length - 1}
                onClick={() => {
                  const next = filteredItems[selectedIndex + 1]
                  if (next) setSelectedRelPath(next.relPath)
                }}
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="df-btn df-btn-primary !py-1 text-xs"
                disabled={savingReview}
                onClick={() => void handleMarkReviewedAndNext()}
              >
                <Check size={13} />
                标记已复查并下一张
              </button>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                onClick={() => setSelectedRelPath(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            <div
              className="flex max-h-64 items-center justify-center overflow-hidden rounded-xl p-2"
              style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
            >
              <img
                src={getWorkspaceMediaUrl(workspace.id, selectedRow.relPath, false)}
                alt={selectedRow.relPath}
                className="max-h-60 object-contain"
              />
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
              {summary.batches.map((b) => {
                const detail = selectedRow.scoresByBatch[b.batchId]
                const adopted = selectedRow.adoptedBatchId === b.batchId
                const captionText = captionsByBatch[b.batchId]?.[selectedRow.relPath] ?? ''
                return (
                  <div
                    key={b.batchId}
                    className="flex flex-col gap-2.5 rounded-xl p-3.5"
                    style={{
                      background: 'var(--surface)',
                      border: `1px solid ${adopted ? 'var(--acc)' : 'var(--line)'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{b.batchName}</span>
                      <span
                        className="rounded-md px-2 py-0.5 text-xs font-bold"
                        style={{
                          background: detail?.hasOnePoint ? 'var(--bad-soft)' : 'var(--raise)',
                          color: detail?.hasOnePoint ? 'var(--bad)' : 'var(--t1)',
                        }}
                      >
                        {detail ? `${detail.weightedScore.toFixed(2)} / 3` : '未评'}
                      </span>
                    </div>

                    {detail?.hasOnePoint && (
                      <div
                        className="flex items-center gap-1 text-[11px]"
                        style={{ color: 'var(--bad)' }}
                      >
                        <AlertCircle size={12} />含 1 分硬伤维度
                      </div>
                    )}

                    {detail && (
                      <div className="flex flex-wrap gap-1.5">
                        {enabledDims.map((dim) => {
                          const s = detail.dimScores[dim.id]
                          return (
                            <span
                              key={dim.id}
                              className="rounded px-1.5 py-0.5 text-[11px]"
                              style={{
                                background:
                                  s === 1
                                    ? 'var(--bad-soft)'
                                    : s === 3
                                      ? 'var(--ok-soft)'
                                      : 'var(--raise)',
                                color: s === 1 ? 'var(--bad)' : s === 3 ? 'var(--ok)' : 'var(--t2)',
                              }}
                            >
                              {dim.name} {s ?? '-'}
                            </span>
                          )
                        })}
                      </div>
                    )}

                    {detail?.comment && (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--t2)' }}>
                        评语：{detail.comment}
                      </p>
                    )}

                    <div
                      className="flex-1 rounded-lg p-2.5 text-xs leading-relaxed whitespace-pre-wrap"
                      style={{
                        background: 'var(--bg)',
                        color: 'var(--t1)',
                        border: '1px solid var(--line)',
                      }}
                    >
                      {captionText || '（无描述文本）'}
                    </div>

                    <button
                      type="button"
                      className={`df-btn w-full text-xs ${adopted ? 'df-btn-primary' : ''}`}
                      disabled={savingReview}
                      onClick={() => void handleAdoptBatch(selectedRow.relPath, b.batchId)}
                    >
                      {adopted ? (
                        <>
                          <Check size={13} />
                          已采用此版本
                        </>
                      ) : (
                        '采用这一版'
                      )}
                    </button>
                  </div>
                )
              })}
            </div>

            <label className="block text-xs" style={{ color: 'var(--t2)' }}>
              复查备注
              <input
                className="df-input mt-1"
                placeholder="记录问题原因或后续优化方向..."
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
              />
            </label>
          </div>
        </div>
      )}

      {/* Evaluation Config Drawer */}
      {configOpen && draftConfig && (
        <div
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col shadow-2xl"
          style={{ background: 'var(--raise)', borderLeft: '1px solid var(--line-2)' }}
        >
          <div
            className="flex h-13 shrink-0 items-center justify-between px-5"
            style={{ borderBottom: '1px solid var(--line)' }}
          >
            <span className="text-sm font-semibold">3 分制评测设置</span>
            <button
              type="button"
              className="df-btn df-btn-ghost !p-1.5"
              onClick={() => setConfigOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            <label className="block" style={{ color: 'var(--t2)' }}>
              裁判模型端点
              <select
                className="df-select mt-1"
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
            </label>

            <div>
              <div className="mb-1.5" style={{ color: 'var(--t2)' }}>
                参评批次（{draftConfig.batchIds.length}）
              </div>
              <div className="space-y-1.5">
                {batches.map((b) => {
                  const checked = draftConfig.batchIds.includes(b.id)
                  return (
                    <label
                      key={b.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2"
                      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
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
                      />
                      <span className="text-xs" style={{ color: 'var(--t1)' }}>
                        {b.name}
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label style={{ color: 'var(--t2)' }}>
                低分复查阈值（1.0 - 3.0）
                <input
                  type="number"
                  step="0.1"
                  min={1}
                  max={3}
                  className="df-input mt-1"
                  value={draftConfig.lowScoreThreshold}
                  onChange={(e) =>
                    setDraftConfig((c) =>
                      c ? { ...c, lowScoreThreshold: Number(e.target.value) || 2.0 } : c,
                    )
                  }
                />
              </label>

              <label
                className="flex cursor-pointer items-center gap-2 self-end rounded-lg px-3 py-2"
                style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              >
                <input
                  type="checkbox"
                  checked={draftConfig.flagAnyOnePoint}
                  onChange={(e) =>
                    setDraftConfig((c) => (c ? { ...c, flagAnyOnePoint: e.target.checked } : c))
                  }
                />
                <span style={{ color: 'var(--t1)' }}>任一维度 1 分强制标待复查</span>
              </label>
            </div>

            <div className="space-y-2.5">
              <div style={{ color: 'var(--t2)' }}>3 分制评分维度与锚点</div>
              {draftConfig.dimensions.map((dim, idx) => (
                <div
                  key={dim.id}
                  className="space-y-2 rounded-xl p-3"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="flex items-center gap-2 font-medium"
                      style={{ color: 'var(--t1)' }}
                    >
                      <input
                        type="checkbox"
                        checked={dim.enabled}
                        onChange={(e) =>
                          setDraftConfig((c) => {
                            if (!c) return c
                            const dims = [...c.dimensions]
                            const target = dims[idx]
                            if (target) dims[idx] = { ...target, enabled: e.target.checked }
                            return { ...c, dimensions: dims }
                          })
                        }
                      />
                      {dim.name}
                    </label>
                    <label className="flex items-center gap-1.5" style={{ color: 'var(--t3)' }}>
                      权重
                      <input
                        type="number"
                        step="0.1"
                        min={0.1}
                        max={10}
                        className="df-input !w-16 !py-0.5 text-xs"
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
                    </label>
                  </div>
                  <div className="space-y-1 text-[11px]" style={{ color: 'var(--t3)' }}>
                    <div>1 分：{dim.rubric1}</div>
                    <div>2 分：{dim.rubric2}</div>
                    <div>3 分：{dim.rubric3}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            className="flex shrink-0 items-center justify-end gap-2 px-5 py-3"
            style={{ borderTop: '1px solid var(--line)' }}
          >
            <button type="button" className="df-btn" onClick={() => setConfigOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="df-btn df-btn-primary"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
            >
              {savingConfig ? '保存中...' : '保存设置'}
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={clearOpen}
        title="清空评测结果"
        description={`确定要清空「${workspace.name}」下的全部 AI 评分与人工复查记录吗？此操作无法撤销。`}
        confirmLabel="确认清空"
        danger
        onConfirm={() => void handleClearEval()}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
