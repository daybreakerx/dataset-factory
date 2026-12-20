import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type BatchItemRecord,
  type BatchWithStats,
  type StrategyItem,
  type WorkspaceItem,
  apiClient,
  getWorkspaceMediaUrl,
  parseJson,
} from '../api.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface LabelingPageProps {
  workspace: WorkspaceItem | null
  batch: BatchWithStats | null
  strategies: StrategyItem[]
  onBatchChanged: () => Promise<void>
  onBatchDeleted: (batchId: string) => void
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

type ItemFilter = 'all' | 'done' | 'queued' | 'failed' | 'missing'

const STATUS_LABELS: Record<
  BatchItemRecord['status'],
  { text: string; bg: string; color: string }
> = {
  queued: { text: '待处理', bg: 'var(--surface)', color: 'var(--t3)' },
  running: { text: '打标中', bg: 'var(--run-soft)', color: 'var(--run)' },
  done: { text: '已完成', bg: 'var(--ok-soft)', color: 'var(--ok)' },
  failed: { text: '失败', bg: 'var(--bad-soft)', color: 'var(--bad)' },
  missing: { text: '已缺失', bg: 'var(--warn-soft)', color: 'var(--warn)' },
}

export function LabelingPage({
  workspace,
  batch,
  strategies,
  onBatchChanged,
  onBatchDeleted,
  onToast,
}: LabelingPageProps) {
  const [items, setItems] = useState<BatchItemRecord[]>([])
  const [liveBatch, setLiveBatch] = useState<BatchWithStats | null>(batch)
  const [running, setRunning] = useState(false)
  const [filter, setFilter] = useState<ItemFilter>('all')
  const [syncing, setSyncing] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  // Detail drawer state
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [draftCaption, setDraftCaption] = useState('')
  const [savingCaption, setSavingCaption] = useState(false)

  const batchId = batch?.id ?? null
  const activeBatchIdRef = useRef<string | null>(batchId)
  const loadSeqRef = useRef(0)
  const lastSyncedItemIdRef = useRef<string | null>(null)
  activeBatchIdRef.current = batchId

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
    lastSyncedItemIdRef.current = null
    setItems([])
    if (!batchId) {
      setRunning(false)
      return
    }
    void loadItems(batchId)
  }, [batchId, loadItems])

  // Subscribe to SSE progress events for active batch
  useEffect(() => {
    if (!batchId || typeof EventSource === 'undefined') return
    const es = new EventSource(`/api/batches/${encodeURIComponent(batchId)}/events`)

    const handleConnected = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as { running?: boolean }
        setRunning(Boolean(data.running))
      } catch {
        // ignore
      }
    }
    const handleStarted = () => setRunning(true)
    const handleItemStarted = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as { itemId: string }
        setItems((prev) =>
          prev.map((it) => (it.id === data.itemId ? { ...it, status: 'running', error: '' } : it)),
        )
      } catch {
        // ignore
      }
    }
    const handleItemDone = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data) as {
          itemId: string
          caption: string
          durationMs: number
        }
        setItems((prev) =>
          prev.map((it) =>
            it.id === data.itemId
              ? {
                  ...it,
                  status: 'done',
                  caption: data.caption,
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
        const data = JSON.parse(e.data) as { itemId: string; error: string }
        setItems((prev) =>
          prev.map((it) =>
            it.id === data.itemId ? { ...it, status: 'failed', error: data.error } : it,
          ),
        )
      } catch {
        // ignore
      }
    }
    const handleStopped = () => {
      setRunning(false)
      void loadItems(batchId)
      void onBatchChanged()
    }

    es.addEventListener('connected', handleConnected as EventListener)
    es.addEventListener('batch_started', handleStarted as EventListener)
    es.addEventListener('item_started', handleItemStarted as EventListener)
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
    const valid = Math.max(0, total - missing)
    const progressPct = valid === 0 ? 0 : Math.round((done / valid) * 100)
    return { total, done, queued, running: runningCount, failed, missing, valid, progressPct }
  }, [items])

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items
    if (filter === 'queued')
      return items.filter((i) => i.status === 'queued' || i.status === 'running')
    return items.filter((i) => i.status === filter)
  }, [items, filter])

  const selectedIndex = useMemo(
    () => (selectedItemId ? filteredItems.findIndex((i) => i.id === selectedItemId) : -1),
    [filteredItems, selectedItemId],
  )
  const selectedItem = selectedIndex >= 0 ? (filteredItems[selectedIndex] ?? null) : null

  useEffect(() => {
    const nextId = selectedItem?.id ?? null
    if (nextId !== lastSyncedItemIdRef.current) {
      lastSyncedItemIdRef.current = nextId
      if (selectedItem) {
        setDraftCaption(selectedItem.caption)
      }
    }
  }, [selectedItem])

  // Keyboard shortcuts J / K / Esc for detail drawer
  useEffect(() => {
    if (!selectedItemId) return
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
      if (e.key === 'j' || e.key === 'J') {
        const next = filteredItems[selectedIndex + 1]
        if (next) setSelectedItemId(next.id)
      } else if (e.key === 'k' || e.key === 'K') {
        const prev = filteredItems[selectedIndex - 1]
        if (prev) setSelectedItemId(prev.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedItemId, selectedIndex, filteredItems, deleteOpen])

  if (!workspace) {
    return (
      <div
        className="flex h-full items-center justify-center p-8 text-sm"
        style={{ color: 'var(--t3)' }}
      >
        请先在左侧关联一个本地图片文件夹作为工作区。
      </div>
    )
  }

  if (!batch || !liveBatch) {
    return (
      <div
        className="flex h-full items-center justify-center p-8 text-sm"
        style={{ color: 'var(--t3)' }}
      >
        请在左侧为「{workspace.name}」新建一个打标批次。
      </div>
    )
  }

  const strategyName =
    strategies.find((s) => s.id === liveBatch.strategyId)?.name ?? liveBatch.strategyId

  const handleSync = async () => {
    setSyncing(true)
    try {
      const res = await apiClient.batches[':id'].sync.$post({ param: { id: liveBatch.id } })
      const data = await parseJson<{
        sync: { added: number; missing: number; restored: number; total: number }
      }>(res)
      await loadItems(liveBatch.id)
      await onBatchChanged()
      onToast(
        'info',
        `已刷新目录：新增 ${data.sync.added}，缺失 ${data.sync.missing}，恢复 ${data.sync.restored}`,
      )
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '刷新目录失败')
    } finally {
      setSyncing(false)
    }
  }

  const handleStart = async () => {
    try {
      const res = await apiClient.batches[':id'].start.$post({ param: { id: liveBatch.id } })
      await parseJson(res)
      setRunning(true)
      onToast('info', '已启动批量打标')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '启动打标失败')
    }
  }

  const handlePause = async () => {
    try {
      const res = await apiClient.batches[':id'].pause.$post({ param: { id: liveBatch.id } })
      await parseJson(res)
      setRunning(false)
      onToast('info', '正在暂停打标...')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '暂停失败')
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
      onToast('ok', `已将 ${data.requeued} 条失败项重新加入队列`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重试失败项出错')
    } finally {
      setRetrying(false)
    }
  }

  const handleExportZip = () => {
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
      onToast('ok', '已保存人工修订描述')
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
      onToast('info', '已重置为待打标，点击“开始/继续打标”将重新生成')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重打失败')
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
  const hasPartialProgress = stats.done > 0 && stats.queued > 0

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <header
        className="flex h-13 shrink-0 items-center justify-between gap-3 px-5"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-[15px] font-semibold" style={{ color: 'var(--t1)' }}>
            {liveBatch.name}
          </h1>
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px]"
            style={{
              background: 'var(--surface)',
              color: 'var(--t2)',
              border: '1px solid var(--line)',
            }}
          >
            策略：{strategyName}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="df-btn df-btn-ghost !px-2.5 text-xs"
            disabled={syncing}
            onClick={() => void handleSync()}
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
            刷新目录
          </button>

          {!allDone && stats.done > 0 && (
            <button type="button" className="df-btn !py-1.5 text-xs" onClick={handleExportZip}>
              <Download size={14} />
              导出 ZIP
            </button>
          )}

          {/* Single dynamic primary CTA */}
          {running ? (
            <button
              type="button"
              className="df-btn df-btn-primary"
              onClick={() => void handlePause()}
            >
              <Pause size={14} />
              暂停
            </button>
          ) : allDone ? (
            <button type="button" className="df-btn df-btn-primary" onClick={handleExportZip}>
              <Download size={14} />
              导出数据集
            </button>
          ) : (
            <button
              type="button"
              className="df-btn df-btn-primary"
              disabled={stats.queued === 0}
              onClick={() => void handleStart()}
            >
              <Play size={14} />
              {hasPartialProgress ? '继续打标' : '开始打标'}
            </button>
          )}

          <button
            type="button"
            className="df-btn df-btn-ghost !p-1.5"
            title="删除批次"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 size={14} style={{ color: 'var(--bad)' }} />
          </button>
        </div>
      </header>

      {/* Progress bar & On-demand problem callout */}
      <div
        className="shrink-0 space-y-2.5 px-5 py-3"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: 'var(--t2)' }}>
            进度：{stats.done} / {stats.valid}（{stats.progressPct}%）
            {running && (
              <span className="ml-2 font-medium" style={{ color: 'var(--run)' }}>
                运行中...
              </span>
            )}
          </span>
          <span style={{ color: 'var(--t3)' }}>{workspace.rootPath}</span>
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full"
          style={{ background: 'var(--surface)' }}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${stats.progressPct}%`,
              background: running ? 'var(--run)' : 'var(--acc)',
            }}
          />
        </div>

        {(stats.failed > 0 || stats.missing > 0) && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-xs"
            style={{
              background: 'var(--bad-soft)',
              border: '1px solid var(--bad)',
              color: 'var(--t1)',
            }}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} style={{ color: 'var(--bad)' }} />
              <span>
                {stats.failed > 0 && `${stats.failed} 张打标失败`}
                {stats.failed > 0 && stats.missing > 0 && '，'}
                {stats.missing > 0 && `${stats.missing} 张原文件已缺失`}
              </span>
            </div>
            {stats.failed > 0 && (
              <button
                type="button"
                className="df-btn !py-1 text-xs"
                disabled={retrying}
                onClick={() => void handleRetryFailed()}
              >
                <RotateCcw size={12} />
                {retrying ? '重试中...' : '重试失败项'}
              </button>
            )}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex items-center gap-1.5 pt-0.5">
          {(
            [
              { id: 'all', label: `全部 (${stats.total})` },
              { id: 'done', label: `已完成 (${stats.done})` },
              { id: 'queued', label: `待处理 (${stats.queued + stats.running})` },
              { id: 'failed', label: `失败 (${stats.failed})` },
              { id: 'missing', label: `已缺失 (${stats.missing})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
                style={{
                  background: active ? 'var(--acc-soft)' : 'transparent',
                  color: active ? 'var(--acc-ink)' : 'var(--t2)',
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Thumbnail Grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {filteredItems.length === 0 ? (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--t3)' }}>
            当前筛选条件下暂无图片
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredItems.map((item) => {
              const badge = STATUS_LABELS[item.status]
              const isSelected = item.id === selectedItemId
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedItemId(item.id)}
                  className="group flex flex-col overflow-hidden rounded-xl text-left transition-all"
                  style={{
                    background: 'var(--surface)',
                    border: `1px solid ${isSelected ? 'var(--acc)' : 'var(--line)'}`,
                    opacity: item.status === 'missing' ? 0.55 : 1,
                  }}
                >
                  <div
                    className="relative aspect-square w-full overflow-hidden"
                    style={{ background: 'var(--raise)' }}
                  >
                    {item.status !== 'missing' ? (
                      <img
                        src={getWorkspaceMediaUrl(workspace.id, item.relPath, true)}
                        alt={item.relPath}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div
                        className="flex h-full items-center justify-center text-xs"
                        style={{ color: 'var(--t3)' }}
                      >
                        原文件缺失
                      </div>
                    )}
                    <span
                      className="absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-medium"
                      style={{ background: badge.bg, color: badge.color }}
                    >
                      {badge.text}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-2.5">
                    <div className="truncate text-xs font-medium" style={{ color: 'var(--t1)' }}>
                      {item.relPath}
                    </div>
                    <p
                      className="line-clamp-2 text-[11px] leading-snug"
                      style={{ color: item.status === 'failed' ? 'var(--bad)' : 'var(--t3)' }}
                    >
                      {item.status === 'failed'
                        ? item.error || '打标失败'
                        : item.caption || '等待生成描述...'}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Slide-over Detail Drawer */}
      {selectedItem && (
        <div
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col shadow-2xl"
          style={{ background: 'var(--raise)', borderLeft: '1px solid var(--line-2)' }}
        >
          <div
            className="flex h-13 shrink-0 items-center justify-between px-4"
            style={{ borderBottom: '1px solid var(--line)' }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold">{selectedItem.relPath}</span>
              <span className="text-[11px]" style={{ color: 'var(--t3)' }}>
                {selectedIndex + 1} / {filteredItems.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                title="上一张 (K)"
                disabled={selectedIndex <= 0}
                onClick={() => {
                  const prev = filteredItems[selectedIndex - 1]
                  if (prev) setSelectedItemId(prev.id)
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                title="下一张 (J)"
                disabled={selectedIndex >= filteredItems.length - 1}
                onClick={() => {
                  const next = filteredItems[selectedIndex + 1]
                  if (next) setSelectedItemId(next.id)
                }}
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                title="关闭 (Esc)"
                onClick={() => setSelectedItemId(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div
              className="flex max-h-80 items-center justify-center overflow-hidden rounded-xl p-2"
              style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
            >
              {selectedItem.status !== 'missing' ? (
                <img
                  src={getWorkspaceMediaUrl(workspace.id, selectedItem.relPath, false)}
                  alt={selectedItem.relPath}
                  className="max-h-76 object-contain"
                />
              ) : (
                <span className="py-12 text-xs" style={{ color: 'var(--t3)' }}>
                  源文件已移动或删除
                </span>
              )}
            </div>

            {selectedItem.error && (
              <div
                className="rounded-lg p-3 text-xs"
                style={{ background: 'var(--bad-soft)', color: 'var(--bad)' }}
              >
                {selectedItem.error}
              </div>
            )}

            <div
              className="flex flex-wrap items-center gap-3 text-[11px]"
              style={{ color: 'var(--t3)' }}
            >
              {selectedItem.modelUsed && <span>模型：{selectedItem.modelUsed}</span>}
              {selectedItem.durationMs != null && (
                <span>耗时：{(selectedItem.durationMs / 1000).toFixed(2)}s</span>
              )}
              <span>快捷键：J 下一张 · K 上一张 · Esc 关闭</span>
            </div>

            <label className="flex flex-1 flex-col text-xs" style={{ color: 'var(--t2)' }}>
              训练描述（Caption）
              <textarea
                rows={8}
                className="df-textarea mt-1.5 flex-1 text-[13px]"
                value={draftCaption}
                onChange={(e) => setDraftCaption(e.target.value)}
                placeholder="输入或修订图片训练描述..."
              />
            </label>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                className="df-btn text-xs"
                disabled={selectedItem.status === 'missing'}
                onClick={() => void handleRequeueSingle()}
              >
                <RotateCcw size={13} />
                单张重打
              </button>
              <button
                type="button"
                className="df-btn df-btn-primary text-xs"
                disabled={savingCaption}
                onClick={() => void handleSaveCaption()}
              >
                <Save size={13} />
                {savingCaption ? '保存中...' : '保存修订'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteOpen}
        title="删除批次"
        description={`确定要删除批次「${liveBatch.name}」及其所有打标记录吗？原始图片文件不会被修改或删除。`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => void handleDeleteBatch()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  )
}
