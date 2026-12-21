import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type ActiveBatchStream,
  type BatchItemRecord,
  type BatchWithStats,
  type EndpointItem,
  type StrategyItem,
  type WorkspaceItem,
  apiClient,
  getWorkspaceMediaUrl,
  parseJson,
} from '../api.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface LabelingPageProps {
  active?: boolean
  workspace: WorkspaceItem | null
  batch: BatchWithStats | null
  strategies: StrategyItem[]
  endpoints: EndpointItem[]
  onBatchChanged: () => Promise<void>
  onBatchDeleted: (batchId: string) => void
  onOpenNewWorkspace: () => void
  onOpenNewBatch: () => void
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

type ItemTab = 'all' | 'done' | 'pending' | 'problem'

interface LiveItemStream {
  itemId: string
  reasoning: string
  caption: string
}

export function LabelingPage({
  active = true,
  workspace,
  batch,
  strategies,
  endpoints,
  onBatchChanged,
  onBatchDeleted,
  onOpenNewWorkspace,
  onOpenNewBatch,
  onToast,
}: LabelingPageProps) {
  const [items, setItems] = useState<BatchItemRecord[]>([])
  const [liveBatch, setLiveBatch] = useState<BatchWithStats | null>(batch)
  const [running, setRunning] = useState(false)
  const [tab, setTab] = useState<ItemTab>('all')
  const [syncing, setSyncing] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)

  // Detail drawer state
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [draftCaption, setDraftCaption] = useState('')
  const [savingCaption, setSavingCaption] = useState(false)
  const [selectedStream, setSelectedStream] = useState<LiveItemStream | null>(null)
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<Record<string, boolean>>({})
  const [liveReasoningExpanded, setLiveReasoningExpanded] = useState(true)

  const batchId = batch?.id ?? null
  const activeBatchIdRef = useRef<string | null>(batchId)
  const selectedItemIdRef = useRef<string | null>(selectedItemId)
  const liveStreamsRef = useRef<Map<string, { reasoning: string; caption: string }>>(new Map())
  const wasActiveRef = useRef(active)
  const loadSeqRef = useRef(0)
  const lastSyncedItemIdRef = useRef<string | null>(null)
  const lastSyncedCaptionRef = useRef<string | null>(null)
  activeBatchIdRef.current = batchId
  selectedItemIdRef.current = selectedItemId

  useEffect(() => {
    if (!moreMenuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.menu')) setMoreMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [moreMenuOpen])

  const loadItems = useCallback(
    async (id: string) => {
      const seq = ++loadSeqRef.current
      try {
        const res = await apiClient.batches[':id'].items.$get({ param: { id } })
        const data = await parseJson<{ batch: BatchWithStats; items: BatchItemRecord[] }>(res)
        if (activeBatchIdRef.current !== id || loadSeqRef.current !== seq) return
        setLiveBatch(data.batch)
        setItems(data.items)
      } catch (err) {
        if (activeBatchIdRef.current !== id || loadSeqRef.current !== seq) return
        onToast('bad', err instanceof Error ? err.message : '加载批次图片失败')
      }
    },
    [onToast],
  )

  useEffect(() => {
    setLiveBatch(batch)
  }, [batch])

  useEffect(() => {
    setSelectedItemId(null)
    setSelectedStream(null)
    setExpandedReasoningIds({})
    setLiveReasoningExpanded(true)
    liveStreamsRef.current.clear()
    lastSyncedItemIdRef.current = null
    lastSyncedCaptionRef.current = null
    setItems([])
    setTab('all')
    setMoreMenuOpen(false)
    if (!batchId) {
      setRunning(false)
      return
    }
    void loadItems(batchId)
  }, [batchId, loadItems])

  // Sync live stream view when user selects another item in the drawer
  useEffect(() => {
    setLiveReasoningExpanded(true)
    if (!selectedItemId) {
      setSelectedStream(null)
      return
    }
    const existing = liveStreamsRef.current.get(selectedItemId)
    setSelectedStream(
      existing
        ? { itemId: selectedItemId, reasoning: existing.reasoning, caption: existing.caption }
        : null,
    )
  }, [selectedItemId])

  // Keep-alive views stay mounted: refresh items on re-activation in case SSE events were missed
  useEffect(() => {
    const wasActive = wasActiveRef.current
    wasActiveRef.current = active
    if (active && !wasActive && batchId) {
      void loadItems(batchId)
    }
  }, [active, batchId, loadItems])

  // Subscribe to SSE progress events for active batch
  useEffect(() => {
    if (!batchId || typeof EventSource === 'undefined') return
    const es = new EventSource(`/api/batches/${encodeURIComponent(batchId)}/events`)
    let connectedOnce = false

    const handleConnected = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as {
          running?: boolean
          activeStreams?: ActiveBatchStream[]
        }
        setRunning(Boolean(data.running))
        liveStreamsRef.current.clear()
        if (Array.isArray(data.activeStreams)) {
          for (const stream of data.activeStreams) {
            liveStreamsRef.current.set(stream.itemId, {
              reasoning: stream.reasoning ?? '',
              caption: stream.caption ?? '',
            })
          }
        }
        const currentSel = selectedItemIdRef.current
        if (currentSel) {
          const hit = liveStreamsRef.current.get(currentSel)
          setSelectedStream(
            hit ? { itemId: currentSel, reasoning: hit.reasoning, caption: hit.caption } : null,
          )
        }
        if (connectedOnce) {
          void loadItems(batchId)
        }
        connectedOnce = true
      } catch {
        // ignore
      }
    }
    const handleStarted = () => setRunning(true)
    const handleItemStarted = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as { itemId: string }
        liveStreamsRef.current.set(data.itemId, { reasoning: '', caption: '' })
        if (selectedItemIdRef.current === data.itemId) {
          setLiveReasoningExpanded(true)
          setSelectedStream({ itemId: data.itemId, reasoning: '', caption: '' })
        }
        setItems((prev) =>
          prev.map((it) =>
            it.id === data.itemId
              ? { ...it, status: 'running', error: '', reasoning: null, reasoningMs: null }
              : it,
          ),
        )
      } catch {
        // ignore
      }
    }
    const handleItemDelta = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as {
          itemId: string
          reasoningDelta?: string
          captionDelta?: string
        }
        const entry = liveStreamsRef.current.get(data.itemId) ?? { reasoning: '', caption: '' }
        if (data.reasoningDelta) entry.reasoning += data.reasoningDelta
        if (data.captionDelta) entry.caption += data.captionDelta
        liveStreamsRef.current.set(data.itemId, entry)

        if (selectedItemIdRef.current === data.itemId) {
          setSelectedStream({
            itemId: data.itemId,
            reasoning: entry.reasoning,
            caption: entry.caption,
          })
        }
      } catch {
        // ignore
      }
    }
    const handleItemDone = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as {
          itemId: string
          caption: string
          reasoning?: string | null
          reasoningMs?: number | null
          modelUsed?: string
          durationMs: number
        }
        liveStreamsRef.current.delete(data.itemId)
        if (selectedItemIdRef.current === data.itemId) {
          setSelectedStream(null)
        }
        setItems((prev) =>
          prev.map((it) =>
            it.id === data.itemId
              ? {
                  ...it,
                  status: 'done',
                  caption: data.caption,
                  reasoning: data.reasoning ?? null,
                  reasoningMs: data.reasoningMs ?? null,
                  modelUsed: data.modelUsed ?? it.modelUsed,
                  durationMs: data.durationMs,
                  error: '',
                }
              : it,
          ),
        )
      } catch {
        // ignore
      }
    }
    const handleItemFailed = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as {
          itemId: string
          error: string
          reasoning?: string | null
          reasoningMs?: number | null
        }
        liveStreamsRef.current.delete(data.itemId)
        if (selectedItemIdRef.current === data.itemId) {
          setSelectedStream(null)
        }
        setItems((prev) =>
          prev.map((it) =>
            it.id === data.itemId
              ? {
                  ...it,
                  status: 'failed',
                  error: data.error,
                  reasoning: data.reasoning ?? null,
                  reasoningMs: data.reasoningMs ?? null,
                }
              : it,
          ),
        )
      } catch {
        // ignore
      }
    }
    const handleStopped = () => {
      liveStreamsRef.current.clear()
      setSelectedStream(null)
      setRunning(false)
      void loadItems(batchId)
      void onBatchChanged()
    }

    es.addEventListener('connected', handleConnected as EventListener)
    es.addEventListener('batch_started', handleStarted as EventListener)
    es.addEventListener('item_started', handleItemStarted as EventListener)
    es.addEventListener('item_delta', handleItemDelta as EventListener)
    es.addEventListener('item_done', handleItemDone as EventListener)
    es.addEventListener('item_failed', handleItemFailed as EventListener)
    es.addEventListener('batch_paused', handleStopped as EventListener)
    es.addEventListener('batch_completed', handleStopped as EventListener)

    return () => {
      es.close()
    }
  }, [batchId, loadItems, onBatchChanged])

  const stats = useMemo(() => {
    let done = 0
    let queued = 0
    let runningCount = 0
    let failed = 0
    let missing = 0
    for (const it of items) {
      if (it.status === 'done') done++
      else if (it.status === 'queued') queued++
      else if (it.status === 'running') runningCount++
      else if (it.status === 'failed') failed++
      else if (it.status === 'missing') missing++
    }
    const total = items.length
    const pending = queued + runningCount
    const problem = failed + missing
    const valid = Math.max(0, total - missing)
    const progressPct = valid === 0 ? 0 : Math.round((done / valid) * 100)
    return {
      total,
      done,
      queued,
      running: runningCount,
      pending,
      failed,
      missing,
      problem,
      valid,
      progressPct,
    }
  }, [items])

  const problemItems = useMemo(
    () => items.filter((i) => i.status === 'failed' || i.status === 'missing'),
    [items],
  )

  const filteredItems = useMemo(() => {
    if (tab === 'all') return items
    if (tab === 'done') return items.filter((i) => i.status === 'done')
    if (tab === 'pending')
      return items.filter((i) => i.status === 'queued' || i.status === 'running')
    return items.filter((i) => i.status === 'failed' || i.status === 'missing')
  }, [items, tab])

  const selectedIndex = useMemo(
    () => (selectedItemId ? filteredItems.findIndex((i) => i.id === selectedItemId) : -1),
    [filteredItems, selectedItemId],
  )
  const selectedItem = selectedIndex >= 0 ? (filteredItems[selectedIndex] ?? null) : null

  useEffect(() => {
    const nextId = selectedItem?.id ?? null
    const nextCaption = selectedItem?.caption ?? null
    if (nextId !== lastSyncedItemIdRef.current) {
      lastSyncedItemIdRef.current = nextId
      lastSyncedCaptionRef.current = nextCaption
      if (selectedItem) {
        setDraftCaption(selectedItem.caption)
      }
      return
    }
    // Same item: adopt caption updates from the server (e.g. after requeue -> done)
    // only when the user has no unsaved local edits.
    if (nextCaption !== lastSyncedCaptionRef.current) {
      const wasClean = draftCaption === (lastSyncedCaptionRef.current ?? '')
      lastSyncedCaptionRef.current = nextCaption
      if (wasClean && nextCaption !== null) {
        setDraftCaption(nextCaption)
      }
    }
  }, [selectedItem, draftCaption])

  const navItem = useCallback(
    (delta: number) => {
      if (filteredItems.length === 0 || selectedIndex < 0) return
      const next =
        filteredItems[(selectedIndex + delta + filteredItems.length) % filteredItems.length]
      if (next) setSelectedItemId(next.id)
    },
    [filteredItems, selectedIndex],
  )

  // Keyboard shortcuts J / K / ArrowRight / ArrowLeft / Esc
  useEffect(() => {
    if (!active || !selectedItemId) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping =
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      if (e.key === 'Escape') {
        if (deleteOpen) return
        setSelectedItemId(null)
        return
      }
      if (isTyping) return
      if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowRight') {
        navItem(1)
      } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowLeft') {
        navItem(-1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, selectedItemId, deleteOpen, navItem])

  if (!workspace) {
    return (
      <div className="wrap fade">
        <div className="mt-20 text-center">
          <div className="text-[15px] font-medium">还没有关联工作目录</div>
          <div className="muted mt-1.5 text-[13px]">
            关联一个本地图片文件夹即可开始批量打标，原始素材严格只读。
          </div>
          <button type="button" className="btn btn-pri mt-6" onClick={onOpenNewWorkspace}>
            <Plus className="h-4 w-4" />
            <span>关联本地文件夹</span>
          </button>
        </div>
      </div>
    )
  }

  if (!liveBatch) {
    return (
      <div className="wrap fade">
        <div className="muted text-[13px]" title={workspace.rootPath}>
          {workspace.name}
        </div>
        <div className="mt-20 text-center">
          <div className="text-[15px] font-medium">这个工作目录还没有打标批次</div>
          <div className="muted mt-1.5 text-[13px]">
            选择一个策略创建批次，系统会冻结该策略的当前快照用于本批打标。
          </div>
          <button type="button" className="btn btn-pri mt-6" onClick={onOpenNewBatch}>
            <Plus className="h-4 w-4" />
            <span>新建批次</span>
          </button>
        </div>
      </div>
    )
  }

  const strategyObj = strategies.find((s) => s.id === liveBatch.strategyId)
  const strategyName = strategyObj?.name ?? liveBatch.strategyId
  const strategyEp =
    endpoints.find((e) => e.id === strategyObj?.endpointId) ?? endpoints.find((e) => e.isDefault)

  const handleStart = async () => {
    try {
      const res = await apiClient.batches[':id'].start.$post({ param: { id: liveBatch.id } })
      await parseJson(res)
      setRunning(true)
      onToast('ok', '开始打标')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '启动打标失败')
    }
  }

  const handlePause = async () => {
    try {
      const res = await apiClient.batches[':id'].pause.$post({ param: { id: liveBatch.id } })
      await parseJson(res)
      setRunning(false)
      onToast('info', '已暂停打标')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '暂停打标失败')
    }
  }

  const handleSync = async () => {
    setMoreMenuOpen(false)
    setSyncing(true)
    try {
      const res = await apiClient.batches[':id'].sync.$post({ param: { id: liveBatch.id } })
      const data = await parseJson<{
        sync: { added: number; missing: number; restored: number; total: number }
      }>(res)
      await loadItems(liveBatch.id)
      await onBatchChanged()
      onToast(
        'ok',
        `同步完成：新增 ${data.sync.added}，缺失 ${data.sync.missing}，恢复 ${data.sync.restored}`,
      )
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '刷新目录失败')
    } finally {
      setSyncing(false)
    }
  }

  const handleRetryFailed = async () => {
    setRetrying(true)
    try {
      const res = await apiClient.batches[':id']['retry-failed'].$post({
        param: { id: liveBatch.id },
      })
      const data = await parseJson<{ requeued: number }>(res)
      await loadItems(liveBatch.id)
      await onBatchChanged()
      onToast('ok', `已将 ${data.requeued} 张失败图片重新加入队列`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重试失败项出错')
    } finally {
      setRetrying(false)
    }
  }

  const handleExportZip = () => {
    setMoreMenuOpen(false)
    window.open(`/api/batches/${encodeURIComponent(liveBatch.id)}/export.zip`, '_blank')
  }

  const handleSaveCaption = async () => {
    if (!selectedItem) return
    setSavingCaption(true)
    try {
      const res = await apiClient.batches[':id'].items[':itemId'].$patch({
        param: { id: liveBatch.id, itemId: selectedItem.id },
        json: { caption: draftCaption },
      })
      const updated = await parseJson<BatchItemRecord>(res)
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)))
      await onBatchChanged()
      onToast('ok', '已保存描述修订')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '保存描述失败')
    } finally {
      setSavingCaption(false)
    }
  }

  const handleRequeueSingle = async () => {
    if (!selectedItem) return
    try {
      const res = await apiClient.batches[':id'].items[':itemId'].requeue.$post({
        param: { id: liveBatch.id, itemId: selectedItem.id },
      })
      const updated = await parseJson<BatchItemRecord>(res)
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)))
      setDraftCaption('')
      onToast('info', `${selectedItem.relPath} 已重新排队`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重新排队失败')
    }
  }

  const handleDeleteBatch = async () => {
    setDeleteOpen(false)
    try {
      const res = await apiClient.batches[':id'].$delete({ param: { id: liveBatch.id } })
      await parseJson(res)
      onBatchDeleted(liveBatch.id)
      onToast('ok', `已删除批次「${liveBatch.name}」`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除批次失败')
    }
  }

  const allDone = stats.valid > 0 && stats.done >= stats.valid && stats.failed === 0
  const hasPartialProgress = stats.done > 0 && stats.pending > 0
  const captionDirty = selectedItem != null && draftCaption !== selectedItem.caption
  const activeDrawerStream =
    selectedItem && selectedStream?.itemId === selectedItem.id ? selectedStream : null

  const renderPersistedReasoning = (item: BatchItemRecord) => {
    if (!item.reasoning) return null
    const expanded = Boolean(expandedReasoningIds[item.id])
    return (
      <div className="mb-3.5">
        <button
          type="button"
          className="muted flex items-center gap-1.5 text-[12px] hover:text-[var(--t1)]"
          onClick={() =>
            setExpandedReasoningIds((prev) => ({
              ...prev,
              [item.id]: !prev[item.id],
            }))
          }
        >
          <ChevronDown className={`h-3.5 w-3.5 transition ${expanded ? '' : '-rotate-90'}`} />
          <span>
            思考过程
            {item.reasoningMs != null ? ` · ${(item.reasoningMs / 1000).toFixed(1)}s` : ''}
          </span>
        </button>
        {expanded && (
          <div className="muted mt-1.5 max-h-[220px] overflow-auto rounded-lg border-l-2 border-[var(--line-2)] bg-[var(--hover)] px-3 py-2 text-[12.5px] leading-[1.7] whitespace-pre-wrap">
            {item.reasoning}
          </div>
        )}
      </div>
    )
  }

  let statusLine: React.ReactNode
  if (running) {
    statusLine = (
      <>
        <span className="inline-flex items-center gap-2">
          <span className="dot pulse" style={{ color: 'var(--run)' }} />
          正在打标
        </span>{' '}
        ·{' '}
        <span className="tnum">
          {stats.done} / {stats.valid}
        </span>{' '}
        张完成
      </>
    )
  } else if (hasPartialProgress) {
    statusLine = (
      <>
        已暂停 ·{' '}
        <span className="tnum">
          {stats.done} / {stats.valid}
        </span>{' '}
        张完成
      </>
    )
  } else if (stats.pending > 0) {
    statusLine = (
      <>
        <span className="tnum">{stats.valid}</span> 张图片待打标 · 使用策略「{strategyName}」
      </>
    )
  } else if (allDone) {
    statusLine = (
      <>
        全部完成 · <span className="tnum">{stats.done}</span> 张图片已有描述
      </>
    )
  } else {
    statusLine = '暂无可打标图片 · 可通过右上角菜单刷新目录'
  }

  const tabItems: Array<{ key: ItemTab; label: string; count: number }> = [
    { key: 'all', label: '全部', count: stats.total },
    { key: 'done', label: '已完成', count: stats.done },
    { key: 'pending', label: '待处理', count: stats.pending },
    { key: 'problem', label: '有问题', count: stats.problem },
  ]

  return (
    <div className="wrap fade">
      {/* Breadcrumb */}
      <div className="muted text-[13px]" title={workspace.rootPath}>
        {workspace.name}
      </div>

      {/* Header row */}
      <div className="mt-1.5 flex items-center gap-3">
        <h1 className="flex-1 truncate text-[28px] font-semibold tracking-tight">
          {liveBatch.name}
        </h1>

        <div className="relative">
          <button
            type="button"
            className="btn btn-text btn-sm icon"
            title="批次操作"
            onClick={(e) => {
              e.stopPropagation()
              setMoreMenuOpen((v) => !v)
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {moreMenuOpen && (
            <div className="menu top-9 right-0 min-w-[210px]">
              <button type="button" disabled={syncing} onClick={() => void handleSync()}>
                <RefreshCw className={`muted h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? '正在刷新目录…' : '刷新目录'}</span>
              </button>
              {stats.done > 0 && (
                <button type="button" onClick={handleExportZip}>
                  <Download className="muted h-4 w-4" />
                  <span>导出 ZIP（{stats.done} 张）</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  onToast(
                    'info',
                    `策略「${strategyName}」${strategyEp ? ` · ${strategyEp.name} / ${strategyEp.model}` : ''}`,
                  )
                }}
              >
                <AlertCircle className="muted h-4 w-4" />
                <span>查看批次快照</span>
              </button>
              <button
                type="button"
                className="!text-[var(--bad)]"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setDeleteOpen(true)
                }}
              >
                <Trash2 className="h-4 w-4" />
                <span>删除批次</span>
              </button>
            </div>
          )}
        </div>

        {/* Single dynamic primary CTA */}
        {running ? (
          <button type="button" className="btn" onClick={() => void handlePause()}>
            <Pause className="h-4 w-4" />
            <span>暂停</span>
          </button>
        ) : allDone ? (
          <button type="button" className="btn btn-pri" onClick={handleExportZip}>
            <Download className="h-4 w-4" />
            <span>导出数据集</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-pri"
            disabled={stats.queued === 0}
            onClick={() => void handleStart()}
          >
            <Play className="h-4 w-4" />
            <span>{hasPartialProgress ? '继续打标' : '开始打标'}</span>
          </button>
        )}
      </div>

      {/* Progress bar & status line */}
      <div className="bar mt-5">
        <i style={{ width: `${stats.progressPct}%` }} />
      </div>
      <div className="mt-2.5 text-[13px] text-[var(--t2)]">{statusLine}</div>

      {/* Problem callout */}
      {problemItems.length > 0 && (
        <div className="callout mt-6">
          <AlertCircle className="h-[18px] w-[18px] shrink-0 text-[var(--bad)]" />
          <div className="min-w-0 flex-1 truncate text-[13.5px]">
            {problemItems.length} 张图片需要你处理
            <span className="muted ml-2">
              {problemItems
                .slice(0, 4)
                .map((p) => p.relPath)
                .join('、')}
              {problemItems.length > 4 ? '…' : ''}
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setTab('problem')}>
            查看
          </button>
          {stats.failed > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={retrying}
              onClick={() => void handleRetryFailed()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>{retrying ? '重试中…' : '重试失败'}</span>
            </button>
          )}
        </div>
      )}

      {/* Underlined tabs */}
      <div className="tabs mt-8">
        {tabItems.map((t) => (
          <button
            key={t.key}
            type="button"
            className={tab === t.key ? 'on' : ''}
            onClick={() => setTab(t.key)}
          >
            <span>{t.label}</span>
            <span className="muted tnum text-[12px]">{t.count}</span>
          </button>
        ))}
      </div>

      {/* Minimalist square thumbnail grid (v4 style) */}
      <div
        className="mt-6 grid gap-x-4 gap-y-5"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))' }}
      >
        {filteredItems.length === 0 ? (
          <div className="muted col-span-full py-16 text-center">这里没有图片</div>
        ) : (
          filteredItems.map((it) => {
            const isSelected = it.id === selectedItemId
            const boxState = it.status === 'queued' ? 'wait' : it.status === 'missing' ? 'gone' : ''
            return (
              <button
                key={it.id}
                type="button"
                className={`tile ${isSelected ? 'sel' : ''}`}
                onClick={() => setSelectedItemId(it.id)}
              >
                <div className={`thumb-box ${boxState}`}>
                  {it.status !== 'missing' ? (
                    <img
                      src={getWorkspaceMediaUrl(workspace.id, it.relPath, true)}
                      alt={it.relPath}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="muted flex h-full w-full items-center justify-center text-[11.5px]">
                      已缺失
                    </div>
                  )}

                  {it.status === 'running' && (
                    <span className="mark bg-black/55">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    </span>
                  )}
                  {(it.status === 'failed' || it.status === 'missing') && (
                    <span className="mark" style={{ background: 'var(--bad)' }}>
                      <AlertCircle className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <div
                  className={`mt-2 truncate text-[12px] ${
                    it.status === 'done' ? 'text-[var(--t2)]' : 'muted'
                  }`}
                >
                  {it.relPath}
                </div>
              </button>
            )
          })
        )}
      </div>

      {/* Slide-over Detail Drawer */}
      {selectedItem && (
        <>
          <button
            type="button"
            className="mask border-0 p-0"
            onClick={() => setSelectedItemId(null)}
            aria-label="关闭"
          />
          <div className="drawer">
            <div className="flex h-14 shrink-0 items-center gap-2 px-5">
              <span className="flex-1 truncate font-medium">{selectedItem.relPath}</span>
              <span className="muted tnum mr-1 text-[12px]">
                {selectedIndex + 1} / {filteredItems.length}
              </span>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="上一张 (K)"
                onClick={() => navItem(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="下一张 (J)"
                onClick={() => navItem(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="关闭 (Esc)"
                onClick={() => setSelectedItemId(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto px-5 pb-6">
              <div
                className={`thumb-box flex aspect-[4/3] items-center justify-center ${
                  selectedItem.status === 'missing' ? 'gone' : ''
                }`}
              >
                {selectedItem.status !== 'missing' ? (
                  <img
                    src={getWorkspaceMediaUrl(workspace.id, selectedItem.relPath, false)}
                    alt={selectedItem.relPath}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="muted text-[13px]">源文件找不到了，可能被移动或删除</span>
                )}
              </div>

              {(selectedItem.modelUsed || selectedItem.durationMs != null) && (
                <div className="muted tnum mt-2.5 flex items-center gap-2 text-[12px]">
                  {selectedItem.modelUsed && <span>{selectedItem.modelUsed}</span>}
                  {selectedItem.durationMs != null && (
                    <span>· {(selectedItem.durationMs / 1000).toFixed(2)}s</span>
                  )}
                </div>
              )}

              <div className="mt-5">
                {selectedItem.status === 'done' ? (
                  <>
                    {renderPersistedReasoning(selectedItem)}
                    <label className="label" htmlFor="item-caption-ta">
                      描述
                    </label>
                    <textarea
                      id="item-caption-ta"
                      className="ta h-[200px]"
                      value={draftCaption}
                      onChange={(e) => setDraftCaption(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                          e.preventDefault()
                          void handleSaveCaption()
                        }
                      }}
                    />
                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        className="btn flex-1"
                        onClick={() => void handleRequeueSingle()}
                      >
                        <RefreshCw className="h-4 w-4" />
                        <span>重新打标</span>
                      </button>
                      {captionDirty ? (
                        <button
                          type="button"
                          className="btn btn-pri flex-1"
                          disabled={savingCaption}
                          onClick={() => void handleSaveCaption()}
                        >
                          <Save className="h-4 w-4" />
                          <span>{savingCaption ? '保存中…' : '保存修订'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-pri flex-1"
                          onClick={() => navItem(1)}
                        >
                          <span>下一张</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </>
                ) : selectedItem.status === 'failed' || selectedItem.status === 'missing' ? (
                  <>
                    <div className="callout">
                      <AlertCircle className="h-[18px] w-[18px] shrink-0 text-[var(--bad)]" />
                      <span className="flex-1 text-[13.5px]">
                        {selectedItem.error ||
                          (selectedItem.status === 'missing'
                            ? '源文件找不到了，可能被移动或删除'
                            : '打标失败')}
                      </span>
                    </div>
                    {selectedItem.status === 'failed' && selectedItem.reasoning && (
                      <div className="mt-4">{renderPersistedReasoning(selectedItem)}</div>
                    )}
                    {selectedItem.status === 'failed' && (
                      <button
                        type="button"
                        className="btn btn-pri mt-4 w-full"
                        onClick={() => void handleRequeueSingle()}
                      >
                        <RefreshCw className="h-4 w-4" />
                        <span>重试这一张</span>
                      </button>
                    )}
                  </>
                ) : selectedItem.status === 'running' ? (
                  <div className="space-y-3.5">
                    {activeDrawerStream?.reasoning && (
                      <div>
                        <button
                          type="button"
                          className="muted flex items-center gap-1.5 text-[12px] hover:text-[var(--t1)]"
                          onClick={() => setLiveReasoningExpanded((v) => !v)}
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition ${
                              liveReasoningExpanded ? '' : '-rotate-90'
                            }`}
                          />
                          <span>{activeDrawerStream.caption ? '思考过程' : '正在思考…'}</span>
                        </button>
                        {liveReasoningExpanded && (
                          <div className="muted mt-1.5 max-h-[220px] overflow-auto rounded-lg border-l-2 border-[var(--line-2)] bg-[var(--hover)] px-3 py-2 text-[12.5px] leading-[1.7] whitespace-pre-wrap">
                            {activeDrawerStream.reasoning}
                          </div>
                        )}
                      </div>
                    )}

                    {activeDrawerStream?.caption ? (
                      <div>
                        <div className="muted mb-1.5 flex items-center gap-1.5 text-[12px]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>正在生成描述…</span>
                        </div>
                        <div className="max-h-[240px] overflow-auto rounded-xl border border-[var(--line-2)] bg-[var(--hover)] px-3.5 py-2.5 text-[13.5px] leading-[1.75] whitespace-pre-wrap">
                          {activeDrawerStream.caption}
                        </div>
                      </div>
                    ) : (
                      <div className="muted flex items-center gap-2 text-[13.5px]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>
                          {activeDrawerStream?.reasoning ? '等待生成最终描述…' : '正在生成描述…'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="muted flex items-center gap-2 text-[13.5px]">
                    <span>还在排队，轮到它时会自动打标</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={deleteOpen}
        title={`删除批次「${liveBatch.name}」？`}
        description="会删除该批次下的所有打标记录，原始图片文件不会被修改或删除。此操作不可撤销。"
        confirmLabel="删除"
        danger
        onConfirm={() => void handleDeleteBatch()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  )
}
