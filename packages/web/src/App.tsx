import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Folder,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
  Tags,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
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

type PageKey = 'strategy' | 'labeling' | 'evaluation' | 'settings'
type StrategySubView = 'chat' | 'skills'
type ThemeMode = 'dark' | 'light'

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem('df-theme')
    return saved === 'light' ? 'light' : 'dark'
  })
  const [activePage, setActivePage] = useState<PageKey>('strategy')
  const [strategyView, setStrategyView] = useState<StrategySubView>('chat')
  const [visitedViews, setVisitedViews] = useState({
    skills: false,
    labeling: false,
    evaluation: false,
    settings: false,
  })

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

  // Sidebar workspace dropdown menu
  const [wdMenuOpen, setWdMenuOpen] = useState(false)
  const wdMenuRef = useRef<HTMLDivElement | null>(null)

  // Modals for Workspace & Batch creation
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

  useEffect(() => {
    if (!wdMenuOpen) return
    const onClick = (e: MouseEvent) => {
      if (wdMenuRef.current && !wdMenuRef.current.contains(e.target as Node)) {
        setWdMenuOpen(false)
      }
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [wdMenuOpen])

  useEffect(() => {
    if (!showNewWorkspace && !showNewBatch) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNewWorkspace(false)
        setShowNewBatch(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showNewWorkspace, showNewBatch])

  const pushToast = useCallback((kind: 'info' | 'ok' | 'bad', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((prev) => [...prev, { id, kind, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 2800)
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
    setVisitedViews((prev) => {
      if (activePage === 'strategy' && strategyView === 'skills' && !prev.skills) {
        return { ...prev, skills: true }
      }
      if (activePage === 'labeling' && !prev.labeling) {
        return { ...prev, labeling: true }
      }
      if (activePage === 'evaluation' && !prev.evaluation) {
        return { ...prev, evaluation: true }
      }
      if (activePage === 'settings' && !prev.settings) {
        return { ...prev, settings: true }
      }
      return prev
    })
  }, [activePage, strategyView])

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

  const getStrategySublabel = (st: StrategyItem) => {
    const ep =
      endpoints.find((e) => e.id === st.endpointId) ?? endpoints.find((e) => e.isDefault) ?? null
    const modelPart = ep ? ep.model : '默认模型'
    return st.skillIds.length > 0 ? `${modelPart} · ${st.skillIds.length} 技能` : modelPart
  }

  const handleGoPage = (page: PageKey) => {
    setWdMenuOpen(false)
    if (page === 'strategy' && activePage === 'strategy' && strategyView === 'skills') {
      setStrategyView('chat')
      return
    }
    setActivePage(page)
    if (page === 'strategy') {
      setStrategyView('chat')
    }
  }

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
      setActivePage('strategy')
      setStrategyView('chat')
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
      pushToast('ok', `已关联工作目录「${created.name}」`)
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
      pushToast('ok', `已移除工作目录「${deleteWsTarget.name}」`)
      setDeleteWsTarget(null)
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '移除工作目录失败')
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
      pushToast('ok', `已创建批次「${created.name}」`)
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
    setStrategyView('chat')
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

  const handleOpenSkill = useCallback((skillId?: string) => {
    if (skillId) setFocusedSkillId(skillId)
    setActivePage('strategy')
    setStrategyView('skills')
  }, [])

  const handlePickStrategy = useCallback((id: string) => {
    setActiveStrategyId(id)
    setActivePage('strategy')
    setStrategyView('chat')
  }, [])

  const handleGoToLabelingBatch = useCallback((batchId?: string) => {
    if (batchId) setActiveBatchId(batchId)
    setActivePage('labeling')
  }, [])

  return (
    <div className="app" data-theme={theme}>
      {/* Left Sidebar (v4 layout) */}
      <aside className="side">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <BrandLogo size={26} />
          <span className="font-semibold tracking-tight">Dataset Factory</span>
        </div>

        {/* Primary vertical navigation */}
        <nav className="space-y-0.5" aria-label="主导航">
          <button
            type="button"
            className={`nav ${activePage === 'strategy' ? 'on' : ''}`}
            onClick={() => handleGoPage('strategy')}
          >
            <FileText className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
            <span>策略</span>
          </button>
          <button
            type="button"
            className={`nav ${activePage === 'labeling' ? 'on' : ''}`}
            onClick={() => handleGoPage('labeling')}
          >
            <Tags className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
            <span>打标</span>
          </button>
          <button
            type="button"
            className={`nav ${activePage === 'evaluation' ? 'on' : ''}`}
            onClick={() => handleGoPage('evaluation')}
          >
            <ClipboardCheck className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
            <span>评测</span>
          </button>
        </nav>

        {/* Contextual list */}
        <div className="space-y-0.5">
          {activePage === 'strategy' && (
            <>
              <div className="grp">
                <span>我的策略</span>
                <button
                  type="button"
                  className="hover:text-[var(--t1)]"
                  title="新建策略"
                  onClick={() => void handleCreateStrategy()}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              {strategies.map((st) => {
                const selected = strategyView === 'chat' && st.id === activeStrategyId
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`sub !h-auto flex-col !items-stretch !gap-0.5 !py-1.5 ${selected ? 'on' : ''}`}
                    onClick={() => handlePickStrategy(st.id)}
                  >
                    <span className="truncate text-left">{st.name}</span>
                    <span className="muted truncate text-left text-[11.5px]">
                      {getStrategySublabel(st)}
                    </span>
                  </button>
                )
              })}
            </>
          )}

          {activePage === 'labeling' && (
            <>
              <div ref={wdMenuRef} className="grp relative">
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-1.5 hover:text-[var(--t1)]"
                  onClick={() => setWdMenuOpen((v) => !v)}
                >
                  <span className="truncate">
                    {activeWorkspace ? activeWorkspace.name : '选择工作目录'}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0" />
                </button>
                {wdMenuOpen && (
                  <div className="menu top-6 left-0">
                    {workspaces.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setActiveWorkspaceId(w.id)
                          setWdMenuOpen(false)
                        }}
                      >
                        <Folder className="muted h-4 w-4 shrink-0" />
                        <span className="flex-1 truncate">{w.name}</span>
                        {w.id === activeWorkspaceId && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--acc-ink)]" />
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setWdMenuOpen(false)
                        setShowNewWorkspace(true)
                      }}
                    >
                      <Plus className="muted h-4 w-4 shrink-0" />
                      <span>关联其他文件夹…</span>
                    </button>
                    {activeWorkspace && (
                      <button
                        type="button"
                        className="!text-[var(--bad)]"
                        onClick={() => {
                          setWdMenuOpen(false)
                          setDeleteWsTarget(activeWorkspace)
                        }}
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>移除当前工作目录</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {batches.map((b) => {
                const valid = Math.max(0, b.stats.total - b.stats.missing)
                const isDone = valid > 0 && b.stats.done >= valid && b.stats.failed === 0
                const isRunning = b.status === 'running' || b.stats.running > 0
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`sub ${b.id === activeBatchId ? 'on' : ''}`}
                    onClick={() => setActiveBatchId(b.id)}
                  >
                    <span className="flex-1 truncate text-left">{b.name}</span>
                    {isRunning ? (
                      <span className="dot pulse" style={{ color: 'var(--run)' }} />
                    ) : isDone ? (
                      <Check className="muted h-3.5 w-3.5 shrink-0" />
                    ) : null}
                  </button>
                )
              })}

              <button
                type="button"
                className="sub muted"
                onClick={() => {
                  if (!activeWorkspaceId) {
                    setShowNewWorkspace(true)
                  } else {
                    setShowNewBatch(true)
                  }
                }}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{activeWorkspaceId ? '新建批次' : '关联文件夹'}</span>
              </button>
            </>
          )}

          {activePage === 'evaluation' && (
            <>
              <div className="grp">
                <span>工作目录</span>
                <button
                  type="button"
                  className="hover:text-[var(--t1)]"
                  title="关联本地文件夹"
                  onClick={() => setShowNewWorkspace(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              {workspaces.length === 0 ? (
                <button
                  type="button"
                  className="sub muted"
                  onClick={() => setShowNewWorkspace(true)}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>关联本地文件夹</span>
                </button>
              ) : (
                workspaces.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={`sub ${w.id === activeWorkspaceId ? 'on' : ''}`}
                    onClick={() => setActiveWorkspaceId(w.id)}
                  >
                    <span className="truncate">{w.name}</span>
                  </button>
                ))
              )}
            </>
          )}
        </div>

        <div className="min-h-6 flex-1" />

        {/* Skill Library entry: docked at sidebar bottom ONLY on Strategy page (matches v4) */}
        {activePage === 'strategy' && (
          <div className="mb-2 border-t border-[var(--line)] pt-3">
            <button
              type="button"
              className={`nav ${strategyView === 'skills' ? 'on' : ''}`}
              onClick={() => handleOpenSkill()}
            >
              <BookOpen className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
              <span className="flex-1 text-left">技能库</span>
              <span className="muted tnum text-[12px]">{skills.length}</span>
            </button>
          </div>
        )}

        {/* Footer: Settings + Theme toggle */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={`nav !w-auto flex-1 ${activePage === 'settings' ? 'on' : ''}`}
            onClick={() => handleGoPage('settings')}
          >
            <SlidersHorizontal className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
            <span>设置</span>
          </button>
          <button
            type="button"
            className="nav !w-9 justify-center !px-0"
            title="切换主题"
            onClick={toggleTheme}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" strokeWidth={1.8} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={1.8} />
            )}
          </button>
        </div>
      </aside>

      {/* Main Content (keep visited views mounted to preserve drafts, scroll, and active streams) */}
      <main className="min-h-0 overflow-hidden">
        <div
          className={
            activePage === 'strategy' && strategyView === 'chat' ? 'h-full overflow-auto' : 'hidden'
          }
        >
          <StrategyPage
            active={activePage === 'strategy' && strategyView === 'chat'}
            strategy={activeStrategy}
            endpoints={endpoints}
            skills={skills}
            onStrategyUpdated={handleStrategyUpdated}
            onStrategyDuplicated={handleStrategyDuplicated}
            onStrategyDeleted={handleStrategyDeleted}
            onOpenSkill={handleOpenSkill}
            onToast={pushToast}
          />
        </div>

        {(visitedViews.skills || (activePage === 'strategy' && strategyView === 'skills')) && (
          <div
            className={
              activePage === 'strategy' && strategyView === 'skills'
                ? 'h-full overflow-auto'
                : 'hidden'
            }
          >
            <SkillLibraryView
              active={activePage === 'strategy' && strategyView === 'skills'}
              skills={skills}
              strategies={strategies}
              initialSkillId={focusedSkillId}
              backStrategy={activeStrategy}
              onBackToStrategy={() => setStrategyView('chat')}
              onSelectStrategy={handlePickStrategy}
              onRefreshAll={refreshAll}
              onToast={pushToast}
            />
          </div>
        )}

        {(visitedViews.labeling || activePage === 'labeling') && (
          <div className={activePage === 'labeling' ? 'h-full overflow-auto' : 'hidden'}>
            <LabelingPage
              active={activePage === 'labeling'}
              workspace={activeWorkspace}
              batch={activeBatch}
              strategies={strategies}
              endpoints={endpoints}
              onBatchChanged={() => refreshBatches(activeWorkspaceId)}
              onBatchDeleted={handleBatchDeleted}
              onOpenNewWorkspace={() => setShowNewWorkspace(true)}
              onOpenNewBatch={() => setShowNewBatch(true)}
              onToast={pushToast}
            />
          </div>
        )}

        {(visitedViews.evaluation || activePage === 'evaluation') && (
          <div className={activePage === 'evaluation' ? 'h-full overflow-auto' : 'hidden'}>
            <EvaluationPage
              active={activePage === 'evaluation'}
              workspace={activeWorkspace}
              batches={batches}
              endpoints={endpoints}
              onOpenNewWorkspace={() => setShowNewWorkspace(true)}
              onGoToLabeling={handleGoToLabelingBatch}
              onToast={pushToast}
            />
          </div>
        )}

        {(visitedViews.settings || activePage === 'settings') && (
          <div className={activePage === 'settings' ? 'h-full overflow-auto' : 'hidden'}>
            <SettingsPage
              endpoints={endpoints}
              dataDir={dataDir}
              onRefreshEndpoints={refreshEndpoints}
              onToast={pushToast}
            />
          </div>
        )}
      </main>

      {/* Link Local Workspace Modal */}
      {showNewWorkspace && (
        <>
          <button
            type="button"
            className="mask z-50 border-0 p-0"
            onClick={() => setShowNewWorkspace(false)}
            aria-label="关闭"
          />
          <form
            onSubmit={(e) => void handleCreateWorkspace(e)}
            className="modal-card"
            aria-label="关联本地文件夹"
          >
            <h3 className="text-[16px] font-semibold">关联本地文件夹</h3>
            <p className="mt-1.5 text-[13px] text-[var(--t2)]">
              原素材文件夹严格只读引用，绝不修改或移动原始图片。
            </p>
            <div className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="new-ws-path">
                  文件夹绝对路径
                </label>
                <input
                  id="new-ws-path"
                  className="inp mono text-[13px]"
                  placeholder="例如 /data/portraits 或 D:\datasets\portraits"
                  value={newWsPath}
                  onChange={(e) => setNewWsPath(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="new-ws-name">
                  显示名称（可选）
                </label>
                <input
                  id="new-ws-name"
                  className="inp"
                  placeholder="留空则使用文件夹名称"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setShowNewWorkspace(false)}>
                取消
              </button>
              <button type="submit" className="btn btn-pri" disabled={creatingWs}>
                {creatingWs ? '关联中…' : '关联'}
              </button>
            </div>
          </form>
        </>
      )}

      {/* Create Batch Modal */}
      {showNewBatch && activeWorkspace && (
        <>
          <button
            type="button"
            className="mask z-50 border-0 p-0"
            onClick={() => setShowNewBatch(false)}
            aria-label="关闭"
          />
          <form
            onSubmit={(e) => void handleCreateBatch(e)}
            className="modal-card"
            aria-label="新建打标批次"
          >
            <h3 className="text-[16px] font-semibold">新建打标批次</h3>
            <p className="mt-1.5 text-[13px] text-[var(--t2)]">
              将在「{activeWorkspace.name}」下冻结所选策略的当前快照。
            </p>
            <div className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="new-batch-name">
                  批次名称
                </label>
                <input
                  id="new-batch-name"
                  className="inp"
                  placeholder="例如 夜景氛围"
                  value={newBatchName}
                  onChange={(e) => setNewBatchName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="new-batch-tag">
                  短标签（可选）
                </label>
                <input
                  id="new-batch-tag"
                  className="inp"
                  placeholder="用于导出文件名，如 s1 / v1"
                  value={newBatchTag}
                  onChange={(e) => setNewBatchTag(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="new-batch-strategy">
                  使用策略
                </label>
                <select
                  id="new-batch-strategy"
                  className="sel"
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
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setShowNewBatch(false)}>
                取消
              </button>
              <button
                type="submit"
                className="btn btn-pri"
                disabled={creatingBatch || !newBatchStrategyId}
              >
                {creatingBatch ? '创建中…' : '创建批次'}
              </button>
            </div>
          </form>
        </>
      )}

      <ConfirmModal
        open={deleteWsTarget !== null}
        title={`移除工作目录「${deleteWsTarget?.name ?? ''}」？`}
        description="会移除该工作目录及其关联的批次与评测记录。本地原始素材文件不会被修改或删除。此操作不可撤销。"
        confirmLabel="移除"
        danger
        onConfirm={() => void handleDeleteWorkspace()}
        onCancel={() => setDeleteWsTarget(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
