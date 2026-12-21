import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Image as ImageIcon,
  MoreHorizontal,
  PanelRight,
  Paperclip,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type EndpointItem,
  type SessionMessage,
  type SkillSummary,
  type StrategyItem,
  type TrialSession,
  apiClient,
  getAttachmentUrl,
  parseJson,
  streamSessionChat,
} from '../api.js'
import { BrandLogo } from '../components/BrandLogo.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface StrategyPageProps {
  active?: boolean
  strategy: StrategyItem | null
  endpoints: EndpointItem[]
  skills: SkillSummary[]
  onStrategyUpdated: (updated: StrategyItem) => void
  onStrategyDuplicated: (copy: StrategyItem) => void
  onStrategyDeleted: (id: string) => void
  onOpenSkill: (skillId?: string) => void
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toTimeString().slice(0, 5)
}

export function StrategyPage({
  active = true,
  strategy,
  endpoints,
  skills,
  onStrategyUpdated,
  onStrategyDuplicated,
  onStrategyDeleted,
  onOpenSkill,
  onToast,
}: StrategyPageProps) {
  const [configOpen, setConfigOpen] = useState(true)
  const [session, setSession] = useState<TrialSession | null>(null)
  const [inputText, setInputText] = useState('')
  const [pendingImagePath, setPendingImagePath] = useState<string | null>(null)
  const [pendingImageName, setPendingImageName] = useState<string>('')
  const [uploadingImage, setUploadingImage] = useState(false)
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [streamingReasoning, setStreamingReasoning] = useState<string | null>(null)
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<Record<string, boolean>>({})
  const [streamingReasoningExpanded, setStreamingReasoningExpanded] = useState(true)
  const [sending, setSending] = useState(false)
  const [summarizingId, setSummarizingId] = useState<string | null>(null)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [draftRules, setDraftRules] = useState<Record<string, string>>({})
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [bodyFlash, setBodyFlash] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  // Menus
  const [openMenu, setOpenMenu] = useState<'model' | 'stmore' | 'addskill' | null>(null)

  // Local editable strategy fields for 600ms debounced autosave + Ctrl+S without breaking native Ctrl+Z
  const [name, setName] = useState(strategy?.name ?? '')
  const [description, setDescription] = useState(strategy?.description ?? '')
  const [endpointId, setEndpointId] = useState<string | null>(strategy?.endpointId ?? null)
  const [skillIds, setSkillIds] = useState<string[]>(strategy?.skillIds ?? [])
  const [body, setBody] = useState(strategy?.body ?? '')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

  const loadedStrategyIdRef = useRef<string | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingPatchRef = useRef<{
    id: string
    patch: {
      name: string
      description: string
      endpointId: string | null
      skillIds: string[]
      body: string
    }
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const messagesContainerRef = useRef<HTMLDivElement | null>(null)
  const shouldFollowRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!openMenu) return
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.menu')) {
        setOpenMenu(null)
      }
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [openMenu])

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  const persistStrategy = useCallback(
    async (
      id: string,
      patch: {
        name: string
        description: string
        endpointId: string | null
        skillIds: string[]
        body: string
      },
      silentToast = true,
    ) => {
      clearSaveTimer()
      pendingPatchRef.current = null
      if (!patch.name.trim()) {
        if (loadedStrategyIdRef.current === id) setSaveState('idle')
        return
      }
      if (loadedStrategyIdRef.current === id) setSaveState('saving')
      try {
        const res = await apiClient.strategies[':id'].$put({
          param: { id },
          json: patch,
        })
        const saved = await parseJson<StrategyItem>(res)
        onStrategyUpdated(saved)
        if (loadedStrategyIdRef.current === id) setSaveState('saved')
        if (!silentToast) onToast('ok', '策略已保存')
      } catch (err) {
        if (loadedStrategyIdRef.current === id) setSaveState('idle')
        onToast('bad', err instanceof Error ? err.message : '保存策略失败')
      }
    },
    [clearSaveTimer, onStrategyUpdated, onToast],
  )

  const flushPendingSave = useCallback(() => {
    const pending = pendingPatchRef.current
    if (pending) {
      void persistStrategy(pending.id, pending.patch, true)
    }
  }, [persistStrategy])

  const scheduleAutoSave = useCallback(
    (next: {
      name: string
      description: string
      endpointId: string | null
      skillIds: string[]
      body: string
    }) => {
      if (!strategy) return
      clearSaveTimer()
      if (!next.name.trim()) {
        pendingPatchRef.current = null
        setSaveState('idle')
        return
      }
      setSaveState('saving')
      const targetId = strategy.id
      pendingPatchRef.current = { id: targetId, patch: next }
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null
        void persistStrategy(targetId, next, true)
      }, 600)
    },
    [strategy, clearSaveTimer, persistStrategy],
  )

  // Flush any pending save when switching strategies
  useEffect(() => {
    if (!strategy) {
      flushPendingSave()
      loadedStrategyIdRef.current = null
      return
    }
    if (loadedStrategyIdRef.current !== strategy.id) {
      flushPendingSave()
      loadedStrategyIdRef.current = strategy.id
      shouldFollowRef.current = true
      setName(strategy.name)
      setDescription(strategy.description)
      setEndpointId(strategy.endpointId)
      setSkillIds(strategy.skillIds)
      setBody(strategy.body)
      setSaveState('idle')
      setDraftRules({})
      setEditingRuleId(null)
      setExpandedReasoningIds({})
      setPendingImagePath(null)
      setPendingImageName('')
      setOpenMenu(null)
    }
  }, [strategy, flushPendingSave])

  // Flush on unmount
  useEffect(() => {
    return () => {
      flushPendingSave()
    }
  }, [flushPendingSave])

  // Ctrl+S / Cmd+S immediate save
  useEffect(() => {
    if (!active || !strategy) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void persistStrategy(strategy.id, { name, description, endpointId, skillIds, body }, false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, strategy, name, description, endpointId, skillIds, body, persistStrategy])

  const strategyId = strategy?.id ?? null

  useEffect(() => {
    if (!strategyId) {
      setSession(null)
      return
    }
    shouldFollowRef.current = true
    let cancelled = false
    void (async () => {
      try {
        const res = await apiClient.strategies[':id'].session.$get({
          param: { id: strategyId },
        })
        const data = await parseJson<TrialSession>(res)
        if (!cancelled) setSession(data)
      } catch (err) {
        if (!cancelled) {
          onToast('bad', err instanceof Error ? err.message : '加载试跑会话失败')
        }
      }
    })()
    return () => {
      cancelled = true
      abortRef.current?.abort()
    }
  }, [strategyId, onToast])

  const messageCount = session?.messages.length ?? 0
  const sessionId = session?.id ?? null

  // Only keep pinning to the bottom while the user is already near it; never fight user scrolling.
  // Direct scrollTop updates avoid stacking smooth-scroll animations on every streamed chunk.
  useEffect(() => {
    if (!active || !sessionId || !shouldFollowRef.current) return
    if (messageCount > 0 || streamingText !== null || streamingReasoning !== null) {
      const el = messagesContainerRef.current
      if (el) {
        el.scrollTop = el.scrollHeight
        // Keep our own bottom-pin scroll from being mistaken for a user upward scroll
        lastScrollTopRef.current = el.scrollTop
      }
    }
  }, [active, sessionId, messageCount, streamingText, streamingReasoning])

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current
    if (!el) return
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const scrolledUp = el.scrollTop < lastScrollTopRef.current
    lastScrollTopRef.current = el.scrollTop
    if (scrolledUp) {
      // Any deliberate upward scroll releases the bottom pin immediately
      shouldFollowRef.current = false
    } else if (distanceToBottom <= 24) {
      shouldFollowRef.current = true
    }
  }

  const defaultEndpoint = useMemo(
    () => endpoints.find((e) => e.isDefault) ?? endpoints[0] ?? null,
    [endpoints],
  )
  const strategyEndpoint = useMemo(
    () => endpoints.find((e) => e.id === endpointId) ?? defaultEndpoint,
    [endpoints, endpointId, defaultEndpoint],
  )
  const effectiveEndpoint = useMemo(() => {
    if (session?.overrideEndpointId) {
      return endpoints.find((e) => e.id === session.overrideEndpointId) ?? strategyEndpoint
    }
    return strategyEndpoint
  }, [endpoints, session?.overrideEndpointId, strategyEndpoint])

  const isOverridden = Boolean(
    session?.overrideEndpointId && session.overrideEndpointId !== (endpointId ?? null),
  )

  const availableSkills = useMemo(
    () => skills.filter((s) => !skillIds.includes(s.id)),
    [skills, skillIds],
  )

  if (!strategy) {
    return (
      <div className="muted flex h-full items-center justify-center p-8 text-sm">
        请从左侧选择或新建一个策略。
      </div>
    )
  }

  const handleAddSkill = (skillId: string) => {
    setOpenMenu(null)
    if (skillIds.includes(skillId)) return
    const nextSkills = [...skillIds, skillId]
    setSkillIds(nextSkills)
    void persistStrategy(strategy.id, {
      name,
      description,
      endpointId,
      skillIds: nextSkills,
      body,
    })
  }

  const handleRemoveSkill = (skillId: string) => {
    const nextSkills = skillIds.filter((s) => s !== skillId)
    setSkillIds(nextSkills)
    void persistStrategy(strategy.id, {
      name,
      description,
      endpointId,
      skillIds: nextSkills,
      body,
    })
  }

  const handleOverrideEndpoint = async (nextEpId: string | null) => {
    setOpenMenu(null)
    if (!session) return
    const normalized = nextEpId === endpointId ? null : nextEpId
    try {
      const res = await apiClient.sessions[':id'].endpoint.$patch({
        param: { id: session.id },
        json: { endpointId: normalized },
      })
      await parseJson(res)
      setSession((prev) => (prev ? { ...prev, overrideEndpointId: normalized } : prev))
      if (!normalized) {
        onToast('info', '已切回策略默认模型')
      } else {
        const picked = endpoints.find((e) => e.id === normalized)
        onToast('info', `本次试标临时切换为 ${picked?.model ?? '所选模型'}，未修改策略`)
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '切换模型失败')
    }
  }

  const handlePromoteEndpoint = async () => {
    if (!session?.overrideEndpointId) return
    const nextEpId = session.overrideEndpointId
    setEndpointId(nextEpId)
    await persistStrategy(strategy.id, {
      name,
      description,
      endpointId: nextEpId,
      skillIds,
      body,
    })
    await handleOverrideEndpoint(null)
    onToast('ok', '已设为策略默认模型')
  }

  const handleResetSession = async () => {
    try {
      const res = await apiClient.strategies[':id'].session.reset.$post({
        param: { id: strategy.id },
      })
      const fresh = await parseJson<TrialSession>(res)
      shouldFollowRef.current = true
      setSession(fresh)
      setPendingImagePath(null)
      setPendingImageName('')
      setDraftRules({})
      setEditingRuleId(null)
      onToast('info', '已开始新对话')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '重置对话失败')
    }
  }

  const handleUploadFile = async (file: File) => {
    if (!session) return
    setUploadingImage(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/attachments`, {
        method: 'POST',
        body: fd,
      })
      const data = await parseJson<{ imageRelPath: string }>(res)
      setPendingImagePath(data.imageRelPath)
      setPendingImageName(file.name)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '上传图片失败')
    } finally {
      setUploadingImage(false)
    }
  }

  const handleDropImage = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file?.type.startsWith('image/')) {
      void handleUploadFile(file)
    }
  }

  const handleStopStream = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setStreamingText(null)
    setStreamingReasoning(null)
    setSending(false)
  }

  const handleSend = async () => {
    if (!session || sending) return
    if (!inputText.trim() && !pendingImagePath) return
    setSending(true)
    shouldFollowRef.current = true
    setStreamingText('')
    setStreamingReasoning('')
    setStreamingReasoningExpanded(true)
    const textToSend = inputText
    const imageToSend = pendingImagePath
    setInputText('')
    setPendingImagePath(null)
    setPendingImageName('')

    const ctrl = new AbortController()
    abortRef.current = ctrl

    try {
      await streamSessionChat(
        session.id,
        {
          content: textToSend,
          imageRelPath: imageToSend,
          overrideEndpointId: session.overrideEndpointId,
        },
        {
          onUser: (msg) => {
            if (ctrl.signal.aborted) return
            setSession((prev) => (prev ? { ...prev, messages: [...prev.messages, msg] } : prev))
          },
          onReasoning: (chunk) => {
            if (ctrl.signal.aborted) return
            setStreamingReasoning((prev) => (prev ?? '') + chunk)
          },
          onDelta: (chunk) => {
            if (ctrl.signal.aborted) return
            setStreamingText((prev) => (prev ?? '') + chunk)
          },
          onDone: (msg) => {
            if (ctrl.signal.aborted) return
            setStreamingText(null)
            setStreamingReasoning(null)
            setSession((prev) => (prev ? { ...prev, messages: [...prev.messages, msg] } : prev))
          },
          onError: (errorMsg) => {
            if (ctrl.signal.aborted) return
            setStreamingText(null)
            setStreamingReasoning(null)
            onToast('bad', errorMsg)
          },
        },
        ctrl.signal,
      )
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onToast('bad', err instanceof Error ? err.message : '发送失败')
      }
    } finally {
      if (abortRef.current === ctrl) {
        setStreamingText(null)
        setStreamingReasoning(null)
        setSending(false)
        abortRef.current = null
      }
    }
  }

  const handleSummarizeRule = async (msg: SessionMessage) => {
    if (!session || !msg.suggestedRule) return
    setSummarizingId(msg.id)
    try {
      const res = await apiClient.sessions[':id']['summarize-rule'].$post({
        param: { id: session.id },
        json: { instruction: draftRules[msg.id] ?? msg.suggestedRule },
      })
      const data = await parseJson<{ rule: string }>(res)
      setDraftRules((prev) => ({ ...prev, [msg.id]: data.rule }))
      onToast('ok', '已提炼精简规则')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '提炼规则失败')
    } finally {
      setSummarizingId(null)
    }
  }

  const handleApplyRule = async (msg: SessionMessage) => {
    if (!session) return
    const ruleText = (draftRules[msg.id] ?? msg.suggestedRule ?? '').trim()
    if (!ruleText) return
    clearSaveTimer()
    pendingPatchRef.current = null
    try {
      const res = await apiClient.sessions[':id'].messages[':messageId']['apply-rule'].$post({
        param: { id: session.id, messageId: msg.id },
        json: { rule: ruleText },
      })
      const data = await parseJson<{ strategy: StrategyItem; rule: string }>(res)
      setBody(data.strategy.body)
      setConfigOpen(true)
      setEditingRuleId(null)
      onStrategyUpdated(data.strategy)
      setSession((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === msg.id ? { ...m, ruleApplied: true, suggestedRule: data.rule } : m,
              ),
            }
          : prev,
      )
      setBodyFlash(true)
      setTimeout(() => setBodyFlash(false), 1200)
      if (bodyRef.current) {
        bodyRef.current.scrollTop = bodyRef.current.scrollHeight
      }
      onToast('ok', '已写进策略提示词')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '写入策略失败')
    }
  }

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onToast('ok', '已复制')
    } catch {
      onToast('bad', '复制失败')
    }
  }

  const handleDuplicate = async () => {
    setOpenMenu(null)
    try {
      const res = await apiClient.strategies[':id'].duplicate.$post({
        param: { id: strategy.id },
      })
      const copy = await parseJson<StrategyItem>(res)
      onStrategyDuplicated(copy)
      onToast('ok', `已复制为「${copy.name}」`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '复制策略失败')
    }
  }

  const handleDelete = async () => {
    clearSaveTimer()
    pendingPatchRef.current = null
    setDeleteOpen(false)
    try {
      const res = await apiClient.strategies[':id'].$delete({
        param: { id: strategy.id },
      })
      await parseJson(res)
      onStrategyDeleted(strategy.id)
      onToast('ok', '策略已删除')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除策略失败')
    }
  }

  const toggleMenu = (key: 'model' | 'stmore' | 'addskill', e: React.MouseEvent) => {
    e.stopPropagation()
    setOpenMenu((prev) => (prev === key ? null : key))
  }

  const messages = session?.messages ?? []

  return (
    <div
      className={`grid h-full ${configOpen ? 'grid-cols-[minmax(0,1fr)_420px]' : 'grid-cols-1'}`}
    >
      {/* Center Trial Chat */}
      <div
        className="flex min-h-0 flex-col"
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDropImage}
      >
        {/* Top bar (borderless v4 style) */}
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-6">
          <span className="truncate font-semibold">{name || strategy.name}</span>

          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              className={`flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] transition ${
                isOverridden
                  ? 'bg-[var(--acc-soft)] text-[var(--acc-ink)]'
                  : 'muted hover:bg-[var(--hover)] hover:text-[var(--t1)]'
              }`}
              title="切换本次试标模型（不改策略默认模型）"
              onClick={(e) => toggleMenu('model', e)}
            >
              <span
                className="dot"
                style={{
                  color: effectiveEndpoint?.hasApiKey
                    ? 'var(--ok)'
                    : effectiveEndpoint
                      ? 'var(--warn)'
                      : 'var(--bad)',
                }}
              />
              <span>{effectiveEndpoint ? effectiveEndpoint.model : '未配置模型'}</span>
              {isOverridden && <span className="text-[11px] opacity-80">· 临时对比</span>}
              <ChevronDown className="h-3 w-3" />
            </button>

            {isOverridden && (
              <>
                <button
                  type="button"
                  className="px-1 text-[12px] text-[var(--acc-ink)] hover:underline"
                  onClick={() => void handlePromoteEndpoint()}
                >
                  设为默认
                </button>
                <button
                  type="button"
                  className="muted px-1 text-[12px] hover:text-[var(--t1)]"
                  onClick={() => void handleOverrideEndpoint(null)}
                >
                  恢复
                </button>
              </>
            )}

            {openMenu === 'model' && (
              <div className="menu top-9 left-0 min-w-[260px]">
                <div className="muted px-2.5 py-1 text-[11.5px]">试标模型（临时切换不改策略）</div>
                {endpoints.length === 0 ? (
                  <div className="muted px-2.5 py-2 text-[12px]">请先在设置页添加模型端点</div>
                ) : (
                  endpoints.map((ep) => {
                    const isDefaultForStrat = ep.id === strategyEndpoint?.id
                    const isCurrent = ep.id === effectiveEndpoint?.id
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => void handleOverrideEndpoint(ep.id)}
                      >
                        <span
                          className="dot"
                          style={{ color: ep.hasApiKey ? 'var(--ok)' : 'var(--warn)' }}
                        />
                        <span className="truncate">
                          {ep.name} · {ep.model}
                        </span>
                        {isDefaultForStrat ? (
                          <span className="muted ml-auto text-[11px]">策略默认</span>
                        ) : isCurrent ? (
                          <Check className="ml-auto h-3.5 w-3.5 text-[var(--acc-ink)]" />
                        ) : null}
                      </button>
                    )
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex-1" />

          <button
            type="button"
            className="btn btn-text btn-sm"
            onClick={() => void handleResetSession()}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新对话</span>
          </button>
          <button
            type="button"
            className={`btn btn-text btn-sm ${configOpen ? '!bg-[var(--hover)] !text-[var(--t1)]' : ''}`}
            onClick={() => setConfigOpen((v) => !v)}
          >
            <PanelRight className="h-3.5 w-3.5" />
            <span>策略配置</span>
          </button>
        </div>

        {/* Messages Stream */}
        <div
          ref={messagesContainerRef}
          onScroll={handleMessagesScroll}
          className="flex-1 overflow-auto"
        >
          <div className="mx-auto max-w-[720px] space-y-7 px-6 pb-6">
            {messages.length === 0 && streamingText === null && streamingReasoning === null && (
              <div className="pt-20 text-center">
                <button
                  type="button"
                  className={`mx-auto grid aspect-[4/3] w-[260px] place-items-center rounded-2xl border border-dashed transition ${
                    dragOver
                      ? 'border-[var(--acc)] bg-[var(--acc-soft)] text-[var(--t1)]'
                      : 'muted border-[var(--line-2)] hover:border-[var(--t3)] hover:text-[var(--t1)]'
                  }`}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span>
                    <ImageIcon className="mx-auto h-7 w-7" strokeWidth={1.6} />
                    <span className="mt-3 block text-[13.5px]">拖入或点击上传一张图片开始试标</span>
                  </span>
                </button>
                <div className="muted mt-4 text-[12.5px]">
                  对结果不满意就直接说怎么改，满意的要求可以一键写进策略的提示词
                </div>
              </div>
            )}

            {messages.map((m) => {
              if (m.role === 'user') {
                return (
                  <div key={m.id} className="fade flex flex-col items-end gap-2">
                    {m.imageRelPath && (
                      <img
                        src={getAttachmentUrl(m.imageRelPath)}
                        alt="试跑样图"
                        className="max-h-[220px] max-w-[220px] rounded-xl object-cover"
                      />
                    )}
                    {m.content && <div className="bubble whitespace-pre-wrap">{m.content}</div>}
                  </div>
                )
              }

              const ruleText = draftRules[m.id] ?? m.suggestedRule ?? ''
              const isEditingRule = editingRuleId === m.id

              return (
                <div key={m.id} className="fade flex gap-3">
                  <div className="mt-0.5 shrink-0">
                    <BrandLogo size={24} />
                  </div>
                  <div className="min-w-0 flex-1">
                    {m.reasoning && (
                      <div className="mb-2.5">
                        <button
                          type="button"
                          className="muted flex items-center gap-1.5 text-[12px] hover:text-[var(--t1)]"
                          onClick={() =>
                            setExpandedReasoningIds((prev) => ({
                              ...prev,
                              [m.id]: !prev[m.id],
                            }))
                          }
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition ${
                              expandedReasoningIds[m.id] ? '' : '-rotate-90'
                            }`}
                          />
                          <span>
                            思考过程
                            {m.reasoningMs != null
                              ? ` · ${(m.reasoningMs / 1000).toFixed(1)}s`
                              : ''}
                          </span>
                        </button>
                        {expandedReasoningIds[m.id] && (
                          <div className="muted mt-1.5 rounded-lg border-l-2 border-[var(--line-2)] bg-[var(--hover)] px-3 py-2 text-[12.5px] leading-[1.7] whitespace-pre-wrap">
                            {m.reasoning}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="text-[14.5px] leading-[1.85] whitespace-pre-wrap">
                      {m.content}
                    </div>
                    <div className="-ml-2 mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        className="btn btn-text btn-sm icon"
                        title="复制"
                        onClick={() => void handleCopyText(m.content)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <span className="muted tnum ml-1 text-[12px]">
                        {[
                          formatTime(m.createdAt),
                          m.durationMs != null ? `${(m.durationMs / 1000).toFixed(1)}s` : '',
                          m.modelUsed ?? '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>

                    {m.suggestedRule && (
                      <div className="mt-2.5">
                        {m.ruleApplied ? (
                          <div className="muted flex items-center gap-1.5 text-[12.5px]">
                            <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
                            <span>已写进策略提示词</span>
                          </div>
                        ) : isEditingRule ? (
                          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--hover)] p-2.5">
                            <input
                              className="inp !h-8 flex-1 text-[13px]"
                              value={ruleText}
                              onChange={(e) =>
                                setDraftRules((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                            />
                            <button
                              type="button"
                              className="btn btn-text btn-sm"
                              disabled={summarizingId === m.id}
                              onClick={() => void handleSummarizeRule(m)}
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>{summarizingId === m.id ? '提炼中…' : 'AI 精简'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-pri btn-sm"
                              onClick={() => void handleApplyRule(m)}
                            >
                              写入提示词
                            </button>
                            <button
                              type="button"
                              className="btn btn-text btn-sm icon"
                              title="收起"
                              onClick={() => setEditingRuleId(null)}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              className="flex items-center gap-2 rounded-xl bg-[var(--acc-soft)] px-3 py-2 text-left text-[13px] transition hover:brightness-110"
                              onClick={() => void handleApplyRule(m)}
                            >
                              <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[var(--acc-ink)]" />
                              <span>把「{ruleText}」写进提示词</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-text btn-sm"
                              disabled={summarizingId === m.id}
                              title="用 AI 精简为更清晰的约束规则"
                              onClick={() => void handleSummarizeRule(m)}
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>{summarizingId === m.id ? '精简中…' : 'AI 精简'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-text btn-sm icon"
                              title="编辑规则文本"
                              onClick={() => setEditingRuleId(m.id)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}

            {(streamingText !== null || streamingReasoning !== null) && (
              <div className="flex gap-3">
                <div className="mt-0.5 shrink-0">
                  <BrandLogo size={24} />
                </div>
                <div className="min-w-0 flex-1">
                  {streamingReasoning && (
                    <div className="mb-2.5">
                      <button
                        type="button"
                        className="muted flex items-center gap-1.5 text-[12px] hover:text-[var(--t1)]"
                        onClick={() => setStreamingReasoningExpanded((v) => !v)}
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition ${
                            streamingReasoningExpanded ? '' : '-rotate-90'
                          }`}
                        />
                        <span>{streamingText ? '思考过程' : '思考中…'}</span>
                      </button>
                      {streamingReasoningExpanded && (
                        <div className="muted mt-1.5 rounded-lg border-l-2 border-[var(--line-2)] bg-[var(--hover)] px-3 py-2 text-[12.5px] leading-[1.7] whitespace-pre-wrap">
                          {streamingReasoning}
                        </div>
                      )}
                    </div>
                  )}
                  {streamingText ? (
                    <div className="text-[14.5px] leading-[1.85] whitespace-pre-wrap">
                      {streamingText}
                    </div>
                  ) : !streamingReasoning ? (
                    <div className="typing flex h-6 items-center gap-1">
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-6 pb-5">
          <div className="mx-auto max-w-[720px]">
            <div className="rounded-2xl border border-[var(--line-2)] bg-[var(--surface)] p-2.5 transition focus-within:border-[var(--acc)] focus-within:shadow-[0_0_0_3px_var(--acc-soft)]">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleUploadFile(file)
                  e.target.value = ''
                }}
              />
              {pendingImagePath && (
                <div className="mb-1.5 inline-flex items-center gap-2 rounded-lg bg-[var(--hover)] p-1.5 pr-2">
                  <img
                    src={getAttachmentUrl(pendingImagePath)}
                    alt="待发送样图"
                    className="h-9 w-9 rounded-md object-cover"
                  />
                  <span className="max-w-[200px] truncate text-[12px]">
                    {pendingImageName || '已附加样图'}
                  </span>
                  <button
                    type="button"
                    className="muted hover:text-[var(--t1)]"
                    aria-label="移除图片"
                    onClick={() => {
                      setPendingImagePath(null)
                      setPendingImageName('')
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <textarea
                rows={2}
                className="bare resize-none px-2 py-1 leading-relaxed"
                placeholder={
                  messages.length > 0
                    ? '告诉模型怎么改，例如：颜色写得更具体一些'
                    : '拖入一张图片，或描述你想试的内容'
                }
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn btn-text btn-sm icon"
                  title="添加图片"
                  disabled={uploadingImage || sending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <span className="muted ml-1 truncate text-[12px]">
                  策略「{name || strategy.name}」
                  {skillIds.length > 0 ? ` · 技能 ${skillIds.join('、')}` : ''}
                  {isOverridden && effectiveEndpoint ? ` · 临时用 ${effectiveEndpoint.model}` : ''}
                </span>
                <div className="flex-1" />
                {sending ? (
                  <button
                    type="button"
                    className="grid h-8 w-8 place-items-center rounded-xl bg-[var(--hover)] text-[var(--t1)] transition hover:bg-[var(--active)]"
                    aria-label="停止生成"
                    title="停止生成"
                    onClick={handleStopStream}
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="grid h-8 w-8 place-items-center rounded-xl bg-[var(--acc)] text-white transition hover:bg-[var(--acc-2)] disabled:opacity-45"
                    aria-label="发送"
                    disabled={!inputText.trim() && !pendingImagePath}
                    onClick={() => void handleSend()}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Collapsible Strategy Config Panel (420px v4 style) */}
      {configOpen && (
        <aside className="flex min-h-0 flex-col border-l border-[var(--line)] bg-[var(--side)]">
          <div className="flex h-14 shrink-0 items-center gap-1.5 px-5">
            <span className="flex-1 text-[13px] font-medium">策略配置</span>
            <span className="muted text-[12px]">
              {saveState === 'saving' ? '保存中…' : '已保存'}
            </span>
            <div className="relative">
              <button
                type="button"
                className="btn btn-text btn-sm icon"
                title="更多操作"
                onClick={(e) => toggleMenu('stmore', e)}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {openMenu === 'stmore' && (
                <div className="menu top-9 right-0">
                  <button type="button" onClick={() => void handleDuplicate()}>
                    <Copy className="muted h-4 w-4" />
                    <span>复制一份策略</span>
                  </button>
                  <button
                    type="button"
                    className="!text-[var(--bad)]"
                    onClick={() => {
                      setOpenMenu(null)
                      setDeleteOpen(true)
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>删除策略</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn-text btn-sm icon"
              title="收起"
              onClick={() => setConfigOpen(false)}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-auto px-5 pb-6">
            <div>
              <label className="label" htmlFor="strat-name">
                策略名称
              </label>
              <input
                id="strat-name"
                className="inp"
                value={name}
                onChange={(e) => {
                  const nextName = e.target.value
                  setName(nextName)
                  scheduleAutoSave({
                    name: nextName,
                    description,
                    endpointId,
                    skillIds,
                    body,
                  })
                }}
              />
            </div>

            <div>
              <label className="label" htmlFor="strat-desc">
                一句话说明
              </label>
              <input
                id="strat-desc"
                className="inp"
                value={description}
                placeholder="用途或适用数据集风格"
                onChange={(e) => {
                  const nextDesc = e.target.value
                  setDescription(nextDesc)
                  scheduleAutoSave({
                    name,
                    description: nextDesc,
                    endpointId,
                    skillIds,
                    body,
                  })
                }}
              />
            </div>

            <div>
              <label className="label" htmlFor="strat-ep">
                默认模型
              </label>
              <select
                id="strat-ep"
                className="sel"
                value={endpointId ?? ''}
                onChange={(e) => {
                  const nextEp = e.target.value || null
                  setEndpointId(nextEp)
                  void persistStrategy(strategy.id, {
                    name,
                    description,
                    endpointId: nextEp,
                    skillIds,
                    body,
                  })
                }}
              >
                <option value="">跟随全局默认端点</option>
                {endpoints.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.name} · {ep.model}
                    {ep.hasApiKey ? '' : '（未配置密钥）'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="strat-body">
                提示词正文
              </label>
              <textarea
                id="strat-body"
                ref={bodyRef}
                className={`ta min-h-[240px] text-[13.5px] ${bodyFlash ? 'flash' : ''}`}
                value={body}
                onChange={(e) => {
                  const nextBody = e.target.value
                  setBody(nextBody)
                  scheduleAutoSave({
                    name,
                    description,
                    endpointId,
                    skillIds,
                    body: nextBody,
                  })
                }}
              />
            </div>

            <div>
              <div className="mb-2 flex items-center">
                <span className="label !mb-0 flex-1">引用的技能</span>
                <button
                  type="button"
                  className="muted text-[12px] hover:text-[var(--t1)]"
                  onClick={() => onOpenSkill()}
                >
                  管理技能库
                </button>
              </div>
              <div className="relative flex flex-wrap gap-2">
                {skillIds.map((sid) => (
                  <span key={sid} className="chip">
                    <BookOpen className="muted h-3.5 w-3.5 shrink-0" />
                    <button
                      type="button"
                      className="hover:text-[var(--t1)]"
                      title="去技能库编辑"
                      onClick={() => onOpenSkill(sid)}
                    >
                      {sid}
                    </button>
                    <button
                      type="button"
                      className="muted hover:text-[var(--t1)]"
                      aria-label={`移除技能 ${sid}`}
                      onClick={() => handleRemoveSkill(sid)}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {availableSkills.length > 0 && (
                  <button
                    type="button"
                    className="chip border border-dashed border-[var(--line-2)] !bg-transparent hover:text-[var(--t1)]"
                    onClick={(e) => toggleMenu('addskill', e)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>添加</span>
                  </button>
                )}
                {openMenu === 'addskill' && (
                  <div className="menu top-9 left-0">
                    {availableSkills.map((sk) => (
                      <button key={sk.id} type="button" onClick={() => handleAddSkill(sk.id)}>
                        <BookOpen className="muted h-4 w-4 shrink-0" />
                        <span className="truncate">{sk.id}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="muted text-[12px] leading-relaxed">
              修改策略会自动保存（支持 Ctrl+S 立即保存），且不会改动已有批次冻结的快照。
            </div>
          </div>
        </aside>
      )}

      <ConfirmModal
        open={deleteOpen}
        title={`删除策略「${name || strategy.name}」？`}
        description="已应用到批次的快照不会受影响。此操作不可撤销。"
        confirmLabel="删除"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  )
}
