import {
  BarChart3,
  BookOpen,
  Layers,
  Moon,
  Plus,
  Settings,
  SlidersHorizontal,
  Sun,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  type EndpointItem,
  type SkillSummary,
  type StrategyItem,
  apiClient,
  parseJson,
} from './api.js'
import { BrandLogo } from './components/BrandLogo.js'
import { ToastContainer, type ToastItem } from './components/Toast.js'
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
  const [activeStrategyId, setActiveStrategyId] = useState<string | null>(null)
  const [focusedSkillId, setFocusedSkillId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])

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

  const refreshAll = useCallback(async () => {
    try {
      const [healthRes, epRes, stratRes, skillRes] = await Promise.all([
        apiClient.health.$get(),
        apiClient.endpoints.$get(),
        apiClient.strategies.$get(),
        apiClient.skills.$get(),
      ])
      const [health, epData, stratData, skillData] = await Promise.all([
        parseJson<{ ok: boolean; dataDir: string }>(healthRes),
        parseJson<{ items: EndpointItem[] }>(epRes),
        parseJson<{ items: StrategyItem[] }>(stratRes),
        parseJson<{ items: SkillSummary[] }>(skillRes),
      ])
      setDataDir(health.dataDir)
      setEndpoints(epData.items)
      setStrategies(stratData.items)
      setSkills(skillData.items)
      setActiveStrategyId((prev) => {
        if (prev && stratData.items.some((s) => s.id === prev)) return prev
        return stratData.items[0]?.id ?? null
      })
    } catch (err) {
      pushToast('bad', err instanceof Error ? err.message : '初始化数据失败')
    }
  }, [pushToast])

  useEffect(() => {
    void refreshAll()
  }, [refreshAll])

  const activeStrategy = strategies.find((s) => s.id === activeStrategyId) ?? null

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

          {activeTab !== 'strategy' && (
            <div className="px-2 py-3 text-xs leading-relaxed" style={{ color: 'var(--t3)' }}>
              {activeTab === 'skills' && '管理跨策略复用的多文件技能文档与参考样例。'}
              {activeTab === 'settings' && '管理 OpenAI 兼容模型端点与本地数据路径。'}
              {activeTab === 'labeling' && '批量标注工作台将在 M4 里程碑接入。'}
              {activeTab === 'evaluation' && '3 分制策略对比评估台将在 M4 里程碑接入。'}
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

        {activeTab === 'labeling' && (
          <div className="flex h-full items-center justify-center p-8">
            <div
              className="max-w-md rounded-xl p-6 text-center"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            >
              <Layers className="mx-auto mb-3" size={24} style={{ color: 'var(--acc)' }} />
              <h2 className="text-base font-semibold">批量标注工作台（M4）</h2>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--t2)' }}>
                将支持本地目录原地索引、SSE 实时进度追踪、缩略图瀑布流、J/K 快捷键人工修订及 LoRA
                ZIP 导出。
              </p>
            </div>
          </div>
        )}

        {activeTab === 'evaluation' && (
          <div className="flex h-full items-center justify-center p-8">
            <div
              className="max-w-md rounded-xl p-6 text-center"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            >
              <BarChart3 className="mx-auto mb-3" size={24} style={{ color: 'var(--acc)' }} />
              <h2 className="text-base font-semibold">3 分制策略对比评估（M4）</h2>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--t2)' }}>
                将支持 1/2/3 分维度评分、1 分硬标复查分诊、多策略横向采纳与 CSV 报告导出。
              </p>
            </div>
          </div>
        )}
      </main>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
