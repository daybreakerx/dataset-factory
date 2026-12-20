import { ChevronLeft, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react'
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
  active?: boolean
  skills: SkillSummary[]
  strategies: StrategyItem[]
  initialSkillId?: string | null
  backStrategy: StrategyItem | null
  onBackToStrategy: () => void
  onSelectStrategy: (strategyId: string) => void
  onRefreshAll: () => Promise<void>
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

export function SkillLibraryView({
  active = true,
  skills,
  strategies,
  initialSkillId,
  backStrategy,
  onBackToStrategy,
  onSelectStrategy,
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)

  const [confirmDeleteSkill, setConfirmDeleteSkill] = useState(false)
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null)

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingSaveRef = useRef<{ skillId: string; relPath: string; content: string } | null>(null)
  const selectedIdRef = useRef<string | null>(selectedId)
  const activeFileRef = useRef<string>(activeFile)

  selectedIdRef.current = selectedId
  activeFileRef.current = activeFile

  useEffect(() => {
    if (!moreMenuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.menu')) setMoreMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [moreMenuOpen])

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  const persistFile = useCallback(
    async (skillId: string, relPath: string, content: string, showToast = false) => {
      clearSaveTimer()
      pendingSaveRef.current = null
      if (selectedIdRef.current === skillId && activeFileRef.current === relPath) {
        setSaveState('saving')
      }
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
        if (showToast) onToast('ok', '技能已保存')
      } catch (err) {
        if (selectedIdRef.current === skillId) setSaveState('idle')
        onToast('bad', err instanceof Error ? err.message : '保存文件失败')
      }
    },
    [clearSaveTimer, onToast],
  )

  const flushPendingSave = useCallback(() => {
    const pending = pendingSaveRef.current
    if (pending) {
      void persistFile(pending.skillId, pending.relPath, pending.content, false)
    }
  }, [persistFile])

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
    flushPendingSave()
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
        setRenameMode(false)
        setAddingFile(false)
        setMoreMenuOpen(false)
      } catch (err) {
        if (!cancelled) {
          onToast('bad', err instanceof Error ? err.message : '加载技能失败')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, flushPendingSave, onToast])

  useEffect(() => {
    return () => {
      flushPendingSave()
    }
  }, [flushPendingSave])

  // Ctrl+S / Cmd+S immediate save
  useEffect(() => {
    if (!active || !detail) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void persistFile(detail.id, activeFile, fileContent, true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, detail, activeFile, fileContent, persistFile])

  const referencingStrategies = useMemo(() => {
    if (!selectedId) return []
    return strategies.filter((s) => s.skillIds.includes(selectedId))
  }, [strategies, selectedId])

  const scheduleFileSave = (skillId: string, relPath: string, content: string) => {
    clearSaveTimer()
    setSaveState('saving')
    pendingSaveRef.current = { skillId, relPath, content }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      void persistFile(skillId, relPath, content, false)
    }, 600)
  }

  const handleSelectFile = (filePath: string) => {
    if (!detail) return
    flushPendingSave()
    setActiveFile(filePath)
    setFileContent(detail.fileContents[filePath] ?? '')
    setSaveState('idle')
  }

  const handleCreateSkill = async () => {
    const clean = newSkillId.trim()
    if (!clean) return
    flushPendingSave()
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
    if (renameValue.trim() === selectedId) {
      setRenameMode(false)
      return
    }
    flushPendingSave()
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
    pendingSaveRef.current = null
    setConfirmDeleteSkill(false)
    try {
      const res = await apiClient.skills[':id'].$delete({ param: { id: selectedId } })
      await parseJson(res)
      setSelectedId(null)
      setDetail(null)
      await onRefreshAll()
      onToast('ok', '技能已删除')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除技能失败')
    }
  }

  const handleAddFile = async () => {
    if (!selectedId || !newFileName.trim()) return
    flushPendingSave()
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
      onToast('ok', `已新增 ${relPath}`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '新增文件失败')
    }
  }

  const handleDeleteFile = async () => {
    if (!selectedId || !confirmDeleteFile) return
    clearSaveTimer()
    pendingSaveRef.current = null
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
    <div className="fade grid h-full grid-cols-[240px_minmax(0,1fr)]">
      {/* Left skill directory pane */}
      <div className="flex min-h-0 flex-col border-r border-[var(--line)] p-4">
        {backStrategy && (
          <button type="button" className="sub muted mb-3 !px-2" onClick={onBackToStrategy}>
            <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">返回「{backStrategy.name}」</span>
          </button>
        )}

        <div className="mb-2 flex items-center px-2">
          <span className="flex-1 text-[15px] font-semibold">技能库</span>
          <button
            type="button"
            className="btn btn-text btn-sm icon"
            title="新建技能"
            onClick={() => setCreatingSkill((v) => !v)}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="muted mb-3 px-2 text-[12px]">多个策略可共用同一份写作规范。</div>

        {creatingSkill && (
          <div className="mb-3 space-y-2 rounded-xl bg-[var(--hover)] p-2.5">
            <input
              className="inp mono !h-8 !px-2.5 text-[12.5px]"
              placeholder="英文 slug，如 lora-style"
              value={newSkillId}
              onChange={(e) => setNewSkillId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateSkill()
                if (e.key === 'Escape') setCreatingSkill(false)
              }}
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={() => setCreatingSkill(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-pri btn-sm"
                onClick={() => void handleCreateSkill()}
              >
                创建
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 space-y-0.5 overflow-auto">
          {skills.map((sk) => (
            <button
              key={sk.id}
              type="button"
              className={`sub !h-auto flex-col !items-stretch !gap-0.5 !py-2 ${
                sk.id === selectedId ? 'on' : ''
              }`}
              onClick={() => setSelectedId(sk.id)}
            >
              <span className="mono truncate text-left text-[12.5px]">{sk.id}</span>
              <span className="muted truncate text-left text-[11.5px]">
                {sk.description || `${sk.files.length} 个文件`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Right full-bleed editor */}
      {detail ? (
        <div className="flex min-h-0 flex-col">
          <div className="flex items-start gap-4 px-9 pt-8 pb-4">
            <div className="min-w-0 flex-1">
              {renameMode ? (
                <div className="flex items-center gap-2">
                  <input
                    className="inp mono !h-9 max-w-[260px] text-[15px]"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleRenameSkill()
                      if (e.key === 'Escape') setRenameMode(false)
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-pri btn-sm"
                    onClick={() => void handleRenameSkill()}
                  >
                    保存
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setRenameMode(false)}>
                    取消
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h1 className="mono truncate text-[24px] font-semibold tracking-tight">
                    {detail.id}
                  </h1>
                  <button
                    type="button"
                    className="btn btn-text btn-sm icon"
                    title="重命名技能"
                    onClick={() => {
                      setRenameValue(detail.id)
                      setRenameMode(true)
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <div className="mt-1 text-[13.5px] text-[var(--t2)]">
                {detail.description || '在 SKILL.md 顶部 frontmatter 中可填写 description 说明'}
              </div>
            </div>

            <span className="muted text-[12px] leading-[30px]">
              {saveState === 'saving' ? '保存中…' : '已保存'}
            </span>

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
                <div className="menu top-9 right-0">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false)
                      setRenameValue(detail.id)
                      setRenameMode(true)
                    }}
                  >
                    <Pencil className="muted h-4 w-4" />
                    <span>重命名技能</span>
                  </button>
                  <button
                    type="button"
                    className="!text-[var(--bad)]"
                    onClick={() => {
                      setMoreMenuOpen(false)
                      setConfirmDeleteSkill(true)
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>删除技能</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Underlined file tabs */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)] px-9">
            {detail.files.map((fp) => {
              const isActive = fp === activeFile
              return (
                <div
                  key={fp}
                  className={`-mb-px flex h-10 items-center gap-1.5 border-b-2 px-3 whitespace-nowrap ${
                    isActive
                      ? 'border-[var(--t1)] font-medium text-[var(--t1)]'
                      : 'muted border-transparent hover:text-[var(--t1)]'
                  }`}
                >
                  <button
                    type="button"
                    className="mono text-[12.5px]"
                    onClick={() => handleSelectFile(fp)}
                  >
                    {fp}
                  </button>
                  {fp !== 'SKILL.md' && (
                    <button
                      type="button"
                      className="muted hover:text-[var(--bad)]"
                      title={`删除 ${fp}`}
                      onClick={() => setConfirmDeleteFile(fp)}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )
            })}

            {addingFile ? (
              <div className="ml-2 flex items-center gap-1.5 py-1">
                <input
                  className="inp mono !h-7 !w-40 !px-2 text-[12px]"
                  placeholder="lighting.md"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddFile()
                    if (e.key === 'Escape') setAddingFile(false)
                  }}
                />
                <button
                  type="button"
                  className="btn btn-pri btn-sm !h-7 !px-2.5 text-[12px]"
                  onClick={() => void handleAddFile()}
                >
                  添加
                </button>
                <button
                  type="button"
                  className="btn btn-text btn-sm !h-7 !px-2 text-[12px]"
                  onClick={() => setAddingFile(false)}
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="muted ml-1 flex h-8 items-center gap-1 px-2 text-[12px] hover:text-[var(--t1)]"
                onClick={() => setAddingFile(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>参考文件</span>
              </button>
            )}
          </div>

          <textarea
            aria-label="技能文件内容编辑器"
            className="bare mono flex-1 resize-none px-9 py-6 text-[13px] leading-[1.9]"
            spellCheck={false}
            value={fileContent}
            onChange={(e) => {
              const next = e.target.value
              setFileContent(next)
              scheduleFileSave(detail.id, activeFile, next)
            }}
          />

          <div className="muted flex h-11 shrink-0 items-center border-t border-[var(--line)] px-9 text-[12px]">
            {referencingStrategies.length > 0 ? (
              <span>
                正被{' '}
                {referencingStrategies.map((st, idx) => (
                  <span key={st.id}>
                    {idx > 0 && '、'}
                    <button
                      type="button"
                      className="mx-0.5 text-[var(--t2)] underline-offset-2 hover:text-[var(--t1)] hover:underline"
                      onClick={() => onSelectStrategy(st.id)}
                    >
                      {st.name}
                    </button>
                  </span>
                ))}{' '}
                引用
              </span>
            ) : (
              <span>还没有策略引用它</span>
            )}
          </div>
        </div>
      ) : (
        <div className="muted grid place-items-center text-[13.5px]">
          还没有技能，点击左上角新建一个
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteSkill}
        title={`删除技能「${selectedId ?? ''}」？`}
        description="引用它的策略会自动移除这个技能，已冻结的批次快照不受影响。此操作不可撤销。"
        confirmLabel="删除"
        danger
        onConfirm={() => void handleDeleteSkill()}
        onCancel={() => setConfirmDeleteSkill(false)}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteFile)}
        title={`删除参考文件「${confirmDeleteFile ?? ''}」？`}
        description="此操作不可撤销。"
        confirmLabel="删除"
        danger
        onConfirm={() => void handleDeleteFile()}
        onCancel={() => setConfirmDeleteFile(null)}
      />
    </div>
  )
}
