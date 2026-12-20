import { FilePlus2, FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type SkillDetail,
  type SkillSummary,
  type StrategyItem,
  apiClient,
  parseJson,
} from '../api.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface SkillLibraryViewProps {
  skills: SkillSummary[]
  strategies: StrategyItem[]
  initialSkillId?: string | null
  onRefreshAll: () => Promise<void>
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

export function SkillLibraryView({
  skills,
  strategies,
  initialSkillId,
  onRefreshAll,
  onToast,
}: SkillLibraryViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSkillId ?? skills[0]?.id ?? null,
  )
  const [detail, setDetail] = useState<SkillDetail | null>(null)
  const [activeFile, setActiveFile] = useState<string>('SKILL.md')
  const [fileContent, setFileContent] = useState<string>('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

  const [newSkillId, setNewSkillId] = useState('')
  const [creatingSkill, setCreatingSkill] = useState(false)
  const [renameMode, setRenameMode] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [newFileName, setNewFileName] = useState('')
  const [addingFile, setAddingFile] = useState(false)

  const [confirmDeleteSkill, setConfirmDeleteSkill] = useState(false)
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null)

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const selectedIdRef = useRef<string | null>(selectedId)
  const activeFileRef = useRef<string>(activeFile)

  selectedIdRef.current = selectedId
  activeFileRef.current = activeFile

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (initialSkillId) setSelectedId(initialSkillId)
  }, [initialSkillId])

  useEffect(() => {
    const firstSkill = skills[0]
    if (!selectedId && firstSkill) {
      setSelectedId(firstSkill.id)
    }
  }, [skills, selectedId])

  useEffect(() => {
    clearSaveTimer()
    if (!selectedId) {
      setDetail(null)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const res = await apiClient.skills[':id'].$get({ param: { id: selectedId } })
        const data = await parseJson<SkillDetail>(res)
        if (cancelled) return
        setDetail(data)
        const targetFile = data.files.includes('SKILL.md')
          ? 'SKILL.md'
          : (data.files[0] ?? 'SKILL.md')
        setActiveFile(targetFile)
        setFileContent(data.fileContents[targetFile] ?? '')
        setSaveState('idle')
      } catch (err) {
        if (!cancelled) {
          onToast('bad', err instanceof Error ? err.message : '加载技能失败')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, clearSaveTimer, onToast])

  useEffect(() => {
    return () => {
      clearSaveTimer()
    }
  }, [clearSaveTimer])

  const referencingStrategies = useMemo(() => {
    if (!selectedId) return []
    return strategies.filter((s) => s.skillIds.includes(selectedId))
  }, [strategies, selectedId])

  const scheduleFileSave = (skillId: string, relPath: string, content: string) => {
    clearSaveTimer()
    setSaveState('saving')
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      void (async () => {
        try {
          const res = await apiClient.skills[':id'].file.$put({
            param: { id: skillId },
            json: { path: relPath, content },
          })
          const updated = await parseJson<SkillDetail>(res)
          if (selectedIdRef.current === skillId) {
            setDetail(updated)
            if (activeFileRef.current === relPath) {
              setSaveState('saved')
            }
          }
        } catch (err) {
          if (selectedIdRef.current === skillId) setSaveState('idle')
          onToast('bad', err instanceof Error ? err.message : '保存文件失败')
        }
      })()
    }, 600)
  }

  const handleSelectFile = (filePath: string) => {
    if (!detail) return
    clearSaveTimer()
    setActiveFile(filePath)
    setFileContent(detail.fileContents[filePath] ?? '')
    setSaveState('idle')
  }

  const handleCreateSkill = async () => {
    const clean = newSkillId.trim()
    if (!clean) return
    clearSaveTimer()
    try {
      const res = await apiClient.skills.$post({ json: { id: clean } })
      const created = await parseJson<SkillDetail>(res)
      setNewSkillId('')
      setCreatingSkill(false)
      await onRefreshAll()
      setSelectedId(created.id)
      onToast('ok', `已创建技能 ${created.id}`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '创建技能失败')
    }
  }

  const handleRenameSkill = async () => {
    if (!selectedId || !renameValue.trim()) return
    clearSaveTimer()
    try {
      const res = await apiClient.skills[':id'].rename.$post({
        param: { id: selectedId },
        json: { newId: renameValue.trim() },
      })
      const renamed = await parseJson<SkillDetail>(res)
      setRenameMode(false)
      await onRefreshAll()
      setSelectedId(renamed.id)
      onToast('ok', `已重命名为 ${renamed.id}`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重命名失败')
    }
  }

  const handleDeleteSkill = async () => {
    if (!selectedId) return
    clearSaveTimer()
    setConfirmDeleteSkill(false)
    try {
      const res = await apiClient.skills[':id'].$delete({ param: { id: selectedId } })
      await parseJson(res)
      setSelectedId(null)
      setDetail(null)
      await onRefreshAll()
      onToast('ok', '已删除技能')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除技能失败')
    }
  }

  const handleAddFile = async () => {
    if (!selectedId || !newFileName.trim()) return
    clearSaveTimer()
    const raw = newFileName.trim()
    const relPath = raw.includes('/')
      ? raw
      : `references/${raw.endsWith('.md') ? raw : `${raw}.md`}`
    try {
      const res = await apiClient.skills[':id'].file.$put({
        param: { id: selectedId },
        json: { path: relPath, content: `# ${relPath}\n\n` },
      })
      const updated = await parseJson<SkillDetail>(res)
      setDetail(updated)
      setActiveFile(relPath)
      setFileContent(updated.fileContents[relPath] ?? '')
      setNewFileName('')
      setAddingFile(false)
      await onRefreshAll()
      onToast('ok', `已新增参考文档 ${relPath}`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '新增文件失败')
    }
  }

  const handleDeleteFile = async () => {
    if (!selectedId || !confirmDeleteFile) return
    clearSaveTimer()
    const target = confirmDeleteFile
    setConfirmDeleteFile(null)
    try {
      const res = await apiClient.skills[':id'].file.$delete({
        param: { id: selectedId },
        json: { path: target },
      })
      const updated = await parseJson<SkillDetail>(res)
      setDetail(updated)
      const fallback = updated.files.includes('SKILL.md') ? 'SKILL.md' : (updated.files[0] ?? '')
      setActiveFile(fallback)
      setFileContent(updated.fileContents[fallback] ?? '')
      await onRefreshAll()
      onToast('ok', `已删除 ${target}`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除文件失败')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Skills Directory Column */}
      <div
        className="flex w-64 shrink-0 flex-col p-3"
        style={{ background: 'var(--side)', borderRight: '1px solid var(--line)' }}
      >
        <div className="mb-3 flex items-center justify-between px-1">
          <span
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--t3)' }}
          >
            共享技能库
          </span>
          <button
            type="button"
            className="df-btn df-btn-ghost !p-1"
            title="新建技能"
            onClick={() => setCreatingSkill((v) => !v)}
          >
            <Plus size={15} />
          </button>
        </div>

        {creatingSkill && (
          <div
            className="mb-3 flex flex-col gap-2 rounded-lg p-2"
            style={{ background: 'var(--surface)' }}
          >
            <input
              className="df-input !py-1 text-xs"
              placeholder="英文 slug，如 lora-style"
              value={newSkillId}
              onChange={(e) => setNewSkillId(e.target.value)}
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                className="df-btn !py-1 text-xs"
                onClick={() => setCreatingSkill(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="df-btn df-btn-primary !py-1 text-xs"
                onClick={() => void handleCreateSkill()}
              >
                创建
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {skills.map((sk) => {
            const active = sk.id === selectedId
            return (
              <button
                key={sk.id}
                type="button"
                onClick={() => setSelectedId(sk.id)}
                className="flex flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors"
                style={{
                  background: active ? 'var(--acc-soft)' : 'transparent',
                  color: active ? 'var(--acc-ink)' : 'var(--t1)',
                }}
              >
                <span className="flex items-center gap-1.5 text-[13px] font-medium">
                  <FolderOpen size={14} />
                  {sk.id}
                </span>
                <span className="mt-0.5 line-clamp-1 text-[11px]" style={{ color: 'var(--t3)' }}>
                  {sk.description || `${sk.files.length} 个文件`}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Multi-file Editor Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {!detail ? (
          <div
            className="flex h-full items-center justify-center text-sm"
            style={{ color: 'var(--t3)' }}
          >
            选择一个技能开始编辑
          </div>
        ) : (
          <>
            <header
              className="flex h-13 shrink-0 items-center justify-between gap-3 px-5"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <div className="flex items-center gap-2.5">
                {renameMode ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      className="df-input !w-48 !py-1 text-xs"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                    />
                    <button
                      type="button"
                      className="df-btn df-btn-primary !py-1 text-xs"
                      onClick={() => void handleRenameSkill()}
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      className="df-btn !py-1 text-xs"
                      onClick={() => setRenameMode(false)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <>
                    <h1 className="text-[15px] font-semibold" style={{ color: 'var(--t1)' }}>
                      {detail.id}
                    </h1>
                    <button
                      type="button"
                      className="df-btn df-btn-ghost !p-1"
                      title="重命名技能"
                      onClick={() => {
                        setRenameValue(detail.id)
                        setRenameMode(true)
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  </>
                )}
                <span className="text-xs" style={{ color: 'var(--t3)' }}>
                  {saveState === 'saving' ? '保存中...' : saveState === 'saved' ? '已自动保存' : ''}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {referencingStrategies.length > 0 && (
                  <span className="text-xs" style={{ color: 'var(--t3)' }}>
                    被 {referencingStrategies.map((s) => s.name).join('、')} 引用
                  </span>
                )}
                <button
                  type="button"
                  className="df-btn df-btn-danger !py-1 text-xs"
                  onClick={() => setConfirmDeleteSkill(true)}
                >
                  <Trash2 size={13} />
                  删除技能
                </button>
              </div>
            </header>

            {/* File Tabs */}
            <div
              className="flex items-center gap-1.5 overflow-x-auto px-5 py-2"
              style={{ borderBottom: '1px solid var(--line)', background: 'var(--surface)' }}
            >
              {detail.files.map((fp) => {
                const isActive = fp === activeFile
                return (
                  <div
                    key={fp}
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs"
                    style={{
                      background: isActive ? 'var(--raise)' : 'transparent',
                      border: `1px solid ${isActive ? 'var(--line-2)' : 'transparent'}`,
                      color: isActive ? 'var(--t1)' : 'var(--t2)',
                    }}
                  >
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 text-inherit"
                      onClick={() => handleSelectFile(fp)}
                    >
                      {fp}
                    </button>
                    {fp !== 'SKILL.md' && (
                      <button
                        type="button"
                        className="ml-1 cursor-pointer border-0 bg-transparent p-0 text-xs opacity-60 hover:opacity-100"
                        style={{ color: 'var(--bad)' }}
                        title={`删除 ${fp}`}
                        onClick={() => setConfirmDeleteFile(fp)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                )
              })}

              {addingFile ? (
                <div className="flex items-center gap-1">
                  <input
                    className="df-input !w-40 !py-0.5 text-xs"
                    placeholder="lighting.md"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="df-btn df-btn-primary !px-2 !py-0.5 text-xs"
                    onClick={() => void handleAddFile()}
                  >
                    添加
                  </button>
                  <button
                    type="button"
                    className="df-btn !px-2 !py-0.5 text-xs"
                    onClick={() => setAddingFile(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="df-btn df-btn-ghost !px-2 !py-1 text-xs"
                  onClick={() => setAddingFile(true)}
                >
                  <FilePlus2 size={13} />
                  新增参考文档
                </button>
              )}
            </div>

            <div className="flex flex-1 flex-col p-5">
              <textarea
                aria-label="技能文件内容编辑器"
                className="df-textarea h-full flex-1 text-[13px]"
                value={fileContent}
                onChange={(e) => {
                  const next = e.target.value
                  setFileContent(next)
                  scheduleFileSave(detail.id, activeFile, next)
                }}
              />
            </div>
          </>
        )}
      </div>

      <ConfirmModal
        open={confirmDeleteSkill}
        title="删除技能"
        description={`确定要删除技能「${selectedId ?? ''}」吗？引用它的策略将自动移除该挂载项。`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => void handleDeleteSkill()}
        onCancel={() => setConfirmDeleteSkill(false)}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteFile)}
        title="删除参考文档"
        description={`确定要删除文件「${confirmDeleteFile ?? ''}」吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => void handleDeleteFile()}
        onCancel={() => setConfirmDeleteFile(null)}
      />
    </div>
  )
}
