import {
  BarChart3,
  BookOpen,
  FolderOpen,
  Layers,
  Moon,
  Plus,
  Settings,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  type BatchWithStats,
  type EndpointItem,
  type SkillSummary,
  type StrategyItem,
  type WorkspaceItem,
  apiClient,
  parseJson,
} from './api.js'
import { BrandLogo } from './components/BrandLogo.js'
import { ConfirmModal } from './components/ConfirmModal.js'
import { ToastContainer, type ToastItem } from './components/Toast.js'
import { EvaluationPage } from './pages/EvaluationPage.js'
import { LabelingPage } from './pages/LabelingPage.js'
import { SettingsPage } from './pages/SettingsPage.js'
import { SkillLibraryView } from './pages/SkillLibraryView.js'
import { StrategyPage } from './pages/StrategyPage.js'

type NavTab = 'strategy' | 'labeling' | 'evaluation' | 'skills' | 'settings'
type ThemeMode = 'dark' | 'light'

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem('df-theme')
    return saved === 'light' ? 'light' : 'dark'
  })
  const [activeTab, setActiveTab] = useState<NavTab>('strategy')
  const [dataDir, setDataDir] = useState('')
  const [endpoints, setEndpoints] = useState<EndpointItem[]>([])
  const [strategies, setStrategies] = useState<StrategyItem[]>([])
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([])
  const [batches, setBatches] = useState<BatchWithStats[]>([])

  const [activeStrategyId, setActiveStrategyId] = useState<string | null>(null)
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null)
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null)
  const [focusedSkillId, setFocusedSkillId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])

  // Inline creation forms for Workspace & Batch
  const [showNewWorkspace, setShowNewWorkspace] = useState(false)
  const [newWsPath, setNewWsPath] = useState('')
  const [newWsName, setNewWsName] = useState('')
  const [creatingWs, setCreatingWs] = useState(false)
  const [deleteWsTarget, setDeleteWsTarget] = useState<WorkspaceItem | null>(null)

  const [showNewBatch, setShowNewBatch] = useState(false)
  const [newBatchName, setNewBatchName] = useState('')
  const [newBatchTag, setNewBatchTag] = useState('')
  const [newBatchStrategyId, setNewBatchStrategyId] = useState('')
  const [creatingBatch, setCreatingBatch] = useState(false)

  const pushToast = useCallback((kind: 'info' | 'ok' | 'bad', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((prev) => [...prev, { id, kind, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 3600)
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark'
      window.localStorage.setItem('df-theme', next)
      return next
    })
  }

  const refreshEndpoints = useCallback(async () => {
    const res = await apiClient.endpoints.$get()
    const data = await parseJson<{ items: EndpointItem[] }>(res)
    setEndpoints(data.items)
  }, [])

  const refreshBatches = useCallback(
    async (wsId: string | null) => {
      if (!wsId) {
        setBatches([])
        setActiveBatchId(null)
        return
      }
      try {
        const res = await apiClient.workspaces[':id'].batches.$get({ param: { id: wsId } })
        const data = await parseJson<{ items: BatchWithStats[] }>(res)
        setBatches(data.items)
        setActiveBatchId((prev) => {
          if (prev && data.items.some((b) => b.id === prev)) return prev
          return data.items[0]?.id ?? null
        })
      } catch (err) {
        setBatches([])
        setActiveBatchId(null)
        pushToast('bad', err instanceof Error ? err.message : '加载批次列表失败')
      }
    },
    [pushToast],
  )

  const refreshAll = useCallback(async () => {
    try {
      const [healthRes, epRes, stratRes, skillRes, wsRes] = await Promise.all([
        apiClient.health.$get(),
        apiClient.endpoints.$get(),
        apiClient.strategies.$get(),
        apiClient.skills.$get(),
        apiClient.workspaces.$get(),
      ])
      const [health, epData, stratData, skillData, wsData] = await Promise.all([
        parseJson<{ ok: boolean; dataDir: string }>(healthRes),
        parseJson<{ items: EndpointItem[] }>(epRes),
        parseJson<{ items: StrategyItem[] }>(stratRes),
        parseJson<{ items: SkillSummary[] }>(skillRes),
        parseJson<{ items: WorkspaceItem[] }>(wsRes),
      ])
      setDataDir(health.dataDir)
      setEndpoints(epData.items)
      setStrategies(stratData.items)
      setSkills(skillData.items)
      setWorkspaces(wsData.items)
      setActiveStrategyId((prev) => {
        if (prev && stratData.items.some((s) => s.id === prev)) return prev
        return stratData.items[0]?.id ?? null
      })
      setNewBatchStrategyId((prev) => prev || stratData.items[0]?.id || '')
      setActiveWorkspaceId((prev) => {
        if (prev && wsData.items.some((w) => w.id === prev)) return prev
        return wsData.items[0]?.id ?? null
      })
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '初始化数据失败')
    }
  }, [pushToast])

  useEffect(() => {
    void refreshAll()
  }, [refreshAll])

  useEffect(() => {
    void refreshBatches(activeWorkspaceId)
  }, [activeWorkspaceId, refreshBatches])

  useEffect(() => {
    if (!strategies.some((s) => s.id === newBatchStrategyId)) {
      setNewBatchStrategyId(strategies[0]?.id ?? '')
    }
  }, [strategies, newBatchStrategyId])

  const activeStrategy = strategies.find((s) => s.id === activeStrategyId) ?? null
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null
  const activeBatch = batches.find((b) => b.id === activeBatchId) ?? null

  const handleCreateStrategy = async () => {
    try {
      const res = await apiClient.strategies.$post({
        json: {
          name: `新策略 ${strategies.length + 1}`,
          description: '',
          endpointId: null,
          skillIds: [],
          body: '请客观、准确地描述画面主体、构图、光线与细节。',
        },
      })
      const created = await parseJson<StrategyItem>(res)
      setStrategies((prev) => [created, ...prev])
      setActiveStrategyId(created.id)
      setActiveTab('strategy')
      pushToast('ok', `已新建策略「${created.name}」`)
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '新建策略失败')
    }
  }

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newWsPath.trim()) return
    setCreatingWs(true)
    try {
      const res = await apiClient.workspaces.$post({
        json: {
          rootPath: newWsPath.trim(),
          ...(newWsName.trim() ? { name: newWsName.trim() } : {}),
        },
      })
      const created = await parseJson<WorkspaceItem>(res)
      setWorkspaces((prev) => [...prev, created])
      setActiveWorkspaceId(created.id)
      setNewWsPath('')
      setNewWsName('')
      setShowNewWorkspace(false)
      pushToast('ok', `已关联工作空间「${created.name}」`)
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '关联文件夹失败')
    } finally {
      setCreatingWs(false)
    }
  }

  const handleDeleteWorkspace = async () => {
    if (!deleteWsTarget) return
    try {
      const res = await apiClient.workspaces[':id'].$delete({
        param: { id: deleteWsTarget.id },
      })
      await parseJson<{ ok: boolean }>(res)
      const deletedId = deleteWsTarget.id
      setWorkspaces((prev) => {
        const next = prev.filter((w) => w.id !== deletedId)
        setActiveWorkspaceId((cur) => (cur === deletedId ? (next[0]?.id ?? null) : cur))
        return next
      })
      pushToast('ok', `已移除工作空间「${deleteWsTarget.name}」`)
      setDeleteWsTarget(null)
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '移除工作空间失败')
    }
  }

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeWorkspaceId || !newBatchName.trim() || !newBatchStrategyId) return
    setCreatingBatch(true)
    try {
      const res = await apiClient.workspaces[':id'].batches.$post({
        param: { id: activeWorkspaceId },
        json: {
          name: newBatchName.trim(),
          tag: newBatchTag.trim() || undefined,
          strategyId: newBatchStrategyId,
        },
      })
      const created = await parseJson<BatchWithStats>(res)
      await refreshBatches(activeWorkspaceId)
      setActiveBatchId(created.id)
      setNewBatchName('')
      setNewBatchTag('')
      setShowNewBatch(false)
      pushToast('ok', `已创建标注批次「${created.name}」`)
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '创建批次失败')
    } finally {
      setCreatingBatch(false)
    }
  }

  const handleStrategyUpdated = useCallback((updated: StrategyItem) => {
    setStrategies((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
  }, [])

  const handleStrategyDuplicated = useCallback((copy: StrategyItem) => {
    setStrategies((prev) => [copy, ...prev])
    setActiveStrategyId(copy.id)
  }, [])

  const handleStrategyDeleted = useCallback((id: string) => {
    setStrategies((prev) => {
      const next = prev.filter((s) => s.id !== id)
      setActiveStrategyId((cur) => (cur === id ? (next[0]?.id ?? null) : cur))
      return next
    })
  }, [])

  const handleBatchDeleted = useCallback((batchId: string) => {
    setBatches((prev) => {
      const next = prev.filter((b) => b.id !== batchId)
      setActiveBatchId((cur) => (cur === batchId ? (next[0]?.id ?? null) : cur))
      return next
    })
  }, [])

  const handleOpenSkill = useCallback((skillId: string) => {
    setFocusedSkillId(skillId)
    setActiveTab('skills')
  }, [])

  return (
    <div
      className="app flex h-screen w-screen overflow-hidden"
      data-theme={theme}
      style={{ background: 'var(--bg)', color: 'var(--t1)' }}
    >
      {/* Unified Left Sidebar */}
      <aside
        className="flex w-60 shrink-0 flex-col"
        style={{ background: 'var(--side)', borderRight: '1px solid var(--line)' }}
      >
        <div
          className="flex h-13 shrink-0 items-center justify-between px-4"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-2.5">
            <BrandLogo size={22} />
            <span className="text-[14px] font-semibold tracking-tight">Dataset Factory</span>
          </div>
          <button
            type="button"
            className="df-btn df-btn-ghost !p-1.5"
            title="切换主题"
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>

        {/* Primary Stage Navigation */}
        <nav
          className="grid grid-cols-3 gap-1 p-2.5"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          {(
            [
              { key: 'strategy', label: '策略', icon: SlidersHorizontal },
              { key: 'labeling', label: '标注', icon: Layers },
              { key: 'evaluation', label: '评估', icon: BarChart3 },
            ] as const
          ).map(({ key, label, icon: Icon }) => {
            const active = activeTab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className="flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium transition-colors"
                style={{
                  background: active ? 'var(--acc-soft)' : 'transparent',
                  color: active ? 'var(--acc-ink)' : 'var(--t2)',
                }}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>

        {/* Contextual List */}
        <div className="flex min-h-0 flex-1 flex-col p-2.5">
          {activeTab === 'strategy' && (
            <>
              <div className="mb-2 flex items-center justify-between px-1.5">
                <span
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--t3)' }}
                >
                  策略列表
                </span>
                <button
                  type="button"
                  className="df-btn df-btn-ghost !p-1"
                  title="新建策略"
                  onClick={() => void handleCreateStrategy()}
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
                {strategies.map((st) => {
                  const selected = st.id === activeStrategyId
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setActiveStrategyId(st.id)}
                      className="flex flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors"
                      style={{
                        background: selected ? 'var(--surface)' : 'transparent',
                        border: `1px solid ${selected ? 'var(--line-2)' : 'transparent'}`,
                        color: selected ? 'var(--t1)' : 'var(--t2)',
                      }}
                    >
                      <span className="line-clamp-1 text-[13px] font-medium">{st.name}</span>
                      <span
                        className="mt-0.5 line-clamp-1 text-[11px]"
                        style={{ color: 'var(--t3)' }}
                      >
                        {st.description || `${st.skillIds.length} 个技能`}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {(activeTab === 'labeling' || activeTab === 'evaluation') && (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              {/* Workspace Section */}
              <div className="flex flex-col">
                <div className="mb-1.5 flex items-center justify-between px-1.5">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--t3)' }}
                  >
                    工作空间
                  </span>
                  <div className="flex items-center gap-0.5">
                    {activeWorkspace && (
                      <button
                        type="button"
                        className="df-btn df-btn-ghost !p-1"
                        title="移除当前工作空间"
                        onClick={() => setDeleteWsTarget(activeWorkspace)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="df-btn df-btn-ghost !p-1"
                      title="关联本地文件夹"
                      onClick={() => setShowNewWorkspace((v) => !v)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>

                {showNewWorkspace && (
                  <form
                    onSubmit={(e) => void handleCreateWorkspace(e)}
                    className="mb-2 flex flex-col gap-1.5 rounded-lg p-2"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                  >
                    <input
                      className="df-input !py-1 text-xs"
                      placeholder="本地目录绝对路径（只读）"
                      value={newWsPath}
                      onChange={(e) => setNewWsPath(e.target.value)}
                      required
                    />
                    <input
                      className="df-input !py-1 text-xs"
                      placeholder="空间名称（可选）"
                      value={newWsName}
                      onChange={(e) => setNewWsName(e.target.value)}
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        className="df-btn df-btn-ghost !px-2 !py-1 text-[11px]"
                        onClick={() => setShowNewWorkspace(false)}
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        disabled={creatingWs}
                        className="df-btn df-btn-primary !px-2 !py-1 text-[11px]"
                      >
                        {creatingWs ? '关联中...' : '关联'}
                      </button>
                    </div>
                  </form>
                )}

                {workspaces.length === 0 ? (
                  <div className="px-2 py-2 text-xs" style={{ color: 'var(--t3)' }}>
                    尚未关联素材文件夹，点击右上角 + 关联。
                  </div>
                ) : activeTab === 'labeling' ? (
                  <select
                    aria-label="选择工作空间"
                    className="df-input !py-1.5 text-xs"
                    value={activeWorkspaceId ?? ''}
                    onChange={(e) => setActiveWorkspaceId(e.target.value || null)}
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
                    {workspaces.map((ws) => {
                      const selected = ws.id === activeWorkspaceId
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={() => setActiveWorkspaceId(ws.id)}
                          className="flex flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors"
                          style={{
                            background: selected ? 'var(--surface)' : 'transparent',
                            border: `1px solid ${selected ? 'var(--line-2)' : 'transparent'}`,
                            color: selected ? 'var(--t1)' : 'var(--t2)',
                          }}
                        >
                          <div className="flex items-center gap-1.5">
                            <FolderOpen size={13} />
                            <span className="line-clamp-1 text-[13px] font-medium">{ws.name}</span>
                          </div>
                          <span
                            className="mt-0.5 line-clamp-1 font-mono text-[10px]"
                            style={{ color: 'var(--t3)' }}
                          >
                            {ws.rootPath}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Batches Section (only on Labeling tab) */}
              {activeTab === 'labeling' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="mb-1.5 flex items-center justify-between px-1.5">
                    <span
                      className="text-[11px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--t3)' }}
                    >
                      标注批次
                    </span>
                    <button
                      type="button"
                      className="df-btn df-btn-ghost !p-1"
                      title="新建标注批次"
                      disabled={!activeWorkspaceId}
                      onClick={() => setShowNewBatch((v) => !v)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  {showNewBatch && activeWorkspaceId && (
                    <form
                      onSubmit={(e) => void handleCreateBatch(e)}
                      className="mb-2 flex flex-col gap-1.5 rounded-lg p-2"
                      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                    >
                      <input
                        className="df-input !py-1 text-xs"
                        placeholder="批次名称（如：v1-详细描述）"
                        value={newBatchName}
                        onChange={(e) => setNewBatchName(e.target.value)}
                        required
                      />
                      <input
                        className="df-input !py-1 text-xs"
                        placeholder="短标签（可选，如 A/B）"
                        value={newBatchTag}
                        onChange={(e) => setNewBatchTag(e.target.value)}
                      />
                      <select
                        aria-label="选择标注策略"
                        className="df-input !py-1 text-xs"
                        value={newBatchStrategyId}
                        onChange={(e) => setNewBatchStrategyId(e.target.value)}
                        required
                      >
                        {strategies.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          className="df-btn df-btn-ghost !px-2 !py-1 text-[11px]"
                          onClick={() => setShowNewBatch(false)}
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={creatingBatch || !newBatchStrategyId}
                          className="df-btn df-btn-primary !px-2 !py-1 text-[11px]"
                        >
                          {creatingBatch ? '创建中...' : '创建'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
                    {batches.length === 0 ? (
                      <div className="px-2 py-2 text-xs" style={{ color: 'var(--t3)' }}>
                        {activeWorkspaceId
                          ? '该空间暂无批次，点击 + 新建。'
                          : '请先关联一个本地工作空间。'}
                      </div>
                    ) : (
                      batches.map((b) => {
                        const selected = b.id === activeBatchId
                        const pct =
                          b.stats.total > 0 ? Math.round((b.stats.done / b.stats.total) * 100) : 0
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setActiveBatchId(b.id)}
                            className="flex flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors"
                            style={{
                              background: selected ? 'var(--surface)' : 'transparent',
                              border: `1px solid ${selected ? 'var(--line-2)' : 'transparent'}`,
                              color: selected ? 'var(--t1)' : 'var(--t2)',
                            }}
                          >
                            <div className="flex w-full items-center justify-between gap-1">
                              <span className="line-clamp-1 text-[13px] font-medium">{b.name}</span>
                              {b.tag && (
                                <span
                                  className="shrink-0 rounded px-1 py-0.5 text-[10px]"
                                  style={{
                                    background: 'var(--acc-soft)',
                                    color: 'var(--acc-ink)',
                                  }}
                                >
                                  {b.tag}
                                </span>
                              )}
                            </div>
                            <span
                              className="mt-0.5 text-[11px] tabular-nums"
                              style={{ color: 'var(--t3)' }}
                            >
                              {b.stats.done}/{b.stats.total} ({pct}%)
                              {b.stats.failed > 0 ? ` · ${b.stats.failed} 失败` : ''}
                            </span>
                          </button>
                        )
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {(activeTab === 'skills' || activeTab === 'settings') && (
            <div className="px-2 py-3 text-xs leading-relaxed" style={{ color: 'var(--t3)' }}>
              {activeTab === 'skills' && '管理跨策略复用的多文件技能文档与参考样例。'}
              {activeTab === 'settings' && '管理 OpenAI 兼容模型端点与本地数据路径。'}
            </div>
          )}
        </div>

        {/* Sidebar Footer */}
        <div className="flex flex-col gap-1 p-2.5" style={{ borderTop: '1px solid var(--line)' }}>
          <button
            type="button"
            onClick={() => setActiveTab('skills')}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors"
            style={{
              background: activeTab === 'skills' ? 'var(--acc-soft)' : 'transparent',
              color: activeTab === 'skills' ? 'var(--acc-ink)' : 'var(--t2)',
            }}
          >
            <BookOpen size={15} />
            <span>技能库</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors"
            style={{
              background: activeTab === 'settings' ? 'var(--acc-soft)' : 'transparent',
              color: activeTab === 'settings' ? 'var(--acc-ink)' : 'var(--t2)',
            }}
          >
            <Settings size={15} />
            <span>设置</span>
          </button>
        </div>
      </aside>

      {/* Main Content Canvas */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeTab === 'strategy' && (
          <StrategyPage
            strategy={activeStrategy}
            endpoints={endpoints}
            skills={skills}
            onStrategyUpdated={handleStrategyUpdated}
            onStrategyDuplicated={handleStrategyDuplicated}
            onStrategyDeleted={handleStrategyDeleted}
            onOpenSkill={handleOpenSkill}
            onToast={pushToast}
          />
        )}

        {activeTab === 'labeling' && (
          <LabelingPage
            workspace={activeWorkspace}
            batch={activeBatch}
            strategies={strategies}
            onBatchChanged={() => refreshBatches(activeWorkspaceId)}
            onBatchDeleted={handleBatchDeleted}
            onToast={pushToast}
          />
        )}

        {activeTab === 'evaluation' && (
          <EvaluationPage
            workspace={activeWorkspace}
            batches={batches}
            endpoints={endpoints}
            onToast={pushToast}
          />
        )}

        {activeTab === 'skills' && (
          <SkillLibraryView
            skills={skills}
            strategies={strategies}
            initialSkillId={focusedSkillId}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPage
            endpoints={endpoints}
            dataDir={dataDir}
            onRefreshEndpoints={refreshEndpoints}
            onToast={pushToast}
          />
        )}
      </main>

      <ConfirmModal
        open={deleteWsTarget !== null}
        title="移除工作空间"
        description={
          deleteWsTarget
            ? `确定移除工作空间「${deleteWsTarget.name}」及其关联的批次与评估记录吗？不会修改或删除本地原始素材文件。`
            : ''
        }
        confirmLabel="确认移除"
        danger
        onConfirm={() => void handleDeleteWorkspace()}
        onCancel={() => setDeleteWsTarget(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
