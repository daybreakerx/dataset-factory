import {
  Check,
  Copy,
  ImagePlus,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Send,
  Sparkles,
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
import { ConfirmModal } from '../components/ConfirmModal.js'

interface StrategyPageProps {
  strategy: StrategyItem | null
  endpoints: EndpointItem[]
  skills: SkillSummary[]
  onStrategyUpdated: (updated: StrategyItem) => void
  onStrategyDuplicated: (copy: StrategyItem) => void
  onStrategyDeleted: (id: string) => void
  onOpenSkill: (skillId: string) => void
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

export function StrategyPage({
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
  const [uploadingImage, setUploadingImage] = useState(false)
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [summarizingId, setSummarizingId] = useState<string | null>(null)
  const [draftRules, setDraftRules] = useState<Record<string, string>>({})
  const [deleteOpen, setDeleteOpen] = useState(false)

  // Local editable strategy fields for debounced auto-save without breaking native Ctrl+Z
  const [name, setName] = useState(strategy?.name ?? '')
  const [description, setDescription] = useState(strategy?.description ?? '')
  const [endpointId, setEndpointId] = useState<string | null>(strategy?.endpointId ?? null)
  const [skillIds, setSkillIds] = useState<string[]>(strategy?.skillIds ?? [])
  const [body, setBody] = useState(strategy?.body ?? '')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

  const loadedStrategyIdRef = useRef<string | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!strategy) {
      clearSaveTimer()
      loadedStrategyIdRef.current = null
      return
    }
    if (loadedStrategyIdRef.current !== strategy.id) {
      clearSaveTimer()
      loadedStrategyIdRef.current = strategy.id
      setName(strategy.name)
      setDescription(strategy.description)
      setEndpointId(strategy.endpointId)
      setSkillIds(strategy.skillIds)
      setBody(strategy.body)
      setSaveState('idle')
      setDraftRules({})
      setPendingImagePath(null)
    }
  }, [strategy, clearSaveTimer])

  const strategyId = strategy?.id ?? null

  // Load trial session whenever active strategy changes
  useEffect(() => {
    if (!strategyId) {
      setSession(null)
      return
    }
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
  useEffect(() => {
    if (messageCount > 0 || streamingText !== null) {
      chatEndRef.current?.scrollIntoView?.({ behavior: 'smooth' })
    }
  }, [messageCount, streamingText])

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
    ) => {
      clearSaveTimer()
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
      } catch (err) {
        if (loadedStrategyIdRef.current === id) setSaveState('idle')
        onToast('bad', err instanceof Error ? err.message : '保存策略失败')
      }
    },
    [clearSaveTimer, onStrategyUpdated, onToast],
  )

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
        setSaveState('idle')
        return
      }
      setSaveState('saving')
      const targetId = strategy.id
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null
        void persistStrategy(targetId, next)
      }, 600)
    },
    [strategy, clearSaveTimer, persistStrategy],
  )

  useEffect(() => {
    return () => {
      clearSaveTimer()
    }
  }, [clearSaveTimer])

  const effectiveEndpointId = session?.overrideEndpointId ?? endpointId ?? null
  const isOverridden = Boolean(
    session?.overrideEndpointId && session.overrideEndpointId !== endpointId,
  )

  const effectiveEndpointLabel = useMemo(() => {
    const found =
      endpoints.find((e) => e.id === effectiveEndpointId) ?? endpoints.find((e) => e.isDefault)
    return found ? `${found.name} · ${found.model}` : '未配置模型端点'
  }, [endpoints, effectiveEndpointId])

  if (!strategy) {
    return (
      <div
        className="flex h-full items-center justify-center p-8 text-sm"
        style={{ color: 'var(--t3)' }}
      >
        请从左侧选择或新建一个策略。
      </div>
    )
  }

  const handleToggleSkill = (skillId: string) => {
    const nextSkills = skillIds.includes(skillId)
      ? skillIds.filter((s) => s !== skillId)
      : [...skillIds, skillId]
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
    if (!session) return
    try {
      const res = await apiClient.sessions[':id'].endpoint.$patch({
        param: { id: session.id },
        json: { endpointId: nextEpId },
      })
      await parseJson(res)
      setSession((prev) => (prev ? { ...prev, overrideEndpointId: nextEpId } : prev))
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
    onToast('ok', '已将当前模型设为策略默认模型')
  }

  const handleResetSession = async () => {
    try {
      const res = await apiClient.strategies[':id'].session.reset.$post({
        param: { id: strategy.id },
      })
      const fresh = await parseJson<TrialSession>(res)
      setSession(fresh)
      setPendingImagePath(null)
      setDraftRules({})
      onToast('info', '已清空试跑对话')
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
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '上传图片失败')
    } finally {
      setUploadingImage(false)
    }
  }

  const handleSend = async () => {
    if (!session || sending) return
    if (!inputText.trim() && !pendingImagePath) return
    setSending(true)
    setStreamingText('')
    const textToSend = inputText
    const imageToSend = pendingImagePath
    setInputText('')
    setPendingImagePath(null)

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
          onDelta: (chunk) => {
            if (ctrl.signal.aborted) return
            setStreamingText((prev) => (prev ?? '') + chunk)
          },
          onDone: (msg) => {
            if (ctrl.signal.aborted) return
            setStreamingText(null)
            setSession((prev) => (prev ? { ...prev, messages: [...prev.messages, msg] } : prev))
          },
          onError: (errorMsg) => {
            if (ctrl.signal.aborted) return
            setStreamingText(null)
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
      setStreamingText(null)
      setSending(false)
      abortRef.current = null
    }
  }

  const handleSummarizeRule = async (msg: SessionMessage) => {
    if (!session || !msg.suggestedRule) return
    setSummarizingId(msg.id)
    try {
      const res = await apiClient.sessions[':id']['summarize-rule'].$post({
        param: { id: session.id },
        json: { instruction: msg.suggestedRule },
      })
      const data = await parseJson<{ rule: string }>(res)
      setDraftRules((prev) => ({ ...prev, [msg.id]: data.rule }))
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
    try {
      const res = await apiClient.sessions[':id'].messages[':messageId']['apply-rule'].$post({
        param: { id: session.id, messageId: msg.id },
        json: { rule: ruleText },
      })
      const data = await parseJson<{ strategy: StrategyItem; rule: string }>(res)
      setBody(data.strategy.body)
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
      onToast('ok', '已追加规则到策略提示词')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '写入策略失败')
    }
  }

  const handleDuplicate = async () => {
    try {
      const res = await apiClient.strategies[':id'].duplicate.$post({
        param: { id: strategy.id },
      })
      const copy = await parseJson<StrategyItem>(res)
      onStrategyDuplicated(copy)
      onToast('ok', `已复制策略「${copy.name}」`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '复制策略失败')
    }
  }

  const handleDelete = async () => {
    clearSaveTimer()
    setDeleteOpen(false)
    try {
      const res = await apiClient.strategies[':id'].$delete({
        param: { id: strategy.id },
      })
      await parseJson(res)
      onStrategyDeleted(strategy.id)
      onToast('ok', '已删除策略')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除策略失败')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Main Trial Chat Pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-13 shrink-0 items-center justify-between gap-3 px-5"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate text-[15px] font-semibold" style={{ color: 'var(--t1)' }}>
              {name || strategy.name}
            </h1>
            <span
              className="hidden rounded-full px-2.5 py-0.5 text-[11px] sm:inline-block"
              style={{
                background: 'var(--surface)',
                color: 'var(--t2)',
                border: '1px solid var(--line)',
              }}
            >
              {effectiveEndpointLabel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="试跑临时模型"
              className="df-select !w-auto max-w-[200px] !py-1 text-xs"
              value={session?.overrideEndpointId ?? ''}
              onChange={(e) => void handleOverrideEndpoint(e.target.value || null)}
            >
              <option value="">策略默认模型</option>
              {endpoints.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.name} ({ep.model})
                </option>
              ))}
            </select>

            {isOverridden && (
              <>
                <button
                  type="button"
                  className="df-btn !py-1 text-xs"
                  onClick={() => void handlePromoteEndpoint()}
                >
                  设为默认
                </button>
                <button
                  type="button"
                  className="df-btn df-btn-ghost !py-1 text-xs"
                  onClick={() => void handleOverrideEndpoint(null)}
                >
                  恢复默认
                </button>
              </>
            )}

            <button
              type="button"
              className="df-btn df-btn-ghost !px-2"
              title="清空试跑对话"
              onClick={() => void handleResetSession()}
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              className="df-btn df-btn-ghost !px-2"
              title={configOpen ? '收起策略配置' : '展开策略配置'}
              onClick={() => setConfigOpen((v) => !v)}
            >
              {configOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </button>
          </div>
        </header>

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {(!session || session.messages.length === 0) && streamingText === null && (
              <div
                className="rounded-xl p-6 text-center"
                style={{ background: 'var(--surface)', border: '1px dashed var(--line-2)' }}
              >
                <p className="text-sm font-medium" style={{ color: 'var(--t1)' }}>
                  上传一张样图开始试跑当前策略
                </p>
                <p className="mt-1.5 text-xs" style={{ color: 'var(--t3)' }}>
                  可以在多轮对话中直接纠正模型输出，满意后一键提炼成规则写入策略提示词。
                </p>
              </div>
            )}

            {session?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className="max-w-[85%] rounded-xl px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap"
                  style={
                    msg.role === 'user'
                      ? {
                          background: 'var(--acc-soft)',
                          border: '1px solid var(--acc)',
                          color: 'var(--t1)',
                        }
                      : {
                          background: 'var(--surface)',
                          border: '1px solid var(--line)',
                          color: 'var(--t1)',
                        }
                  }
                >
                  {msg.imageRelPath && (
                    <img
                      src={getAttachmentUrl(msg.imageRelPath)}
                      alt="试跑样图"
                      className="mb-2.5 max-h-60 rounded-lg object-contain"
                    />
                  )}
                  <div>{msg.content}</div>
                  {msg.role === 'assistant' && (msg.modelUsed || msg.durationMs) && (
                    <div
                      className="mt-2 flex items-center gap-2 text-[11px]"
                      style={{ color: 'var(--t3)' }}
                    >
                      {msg.modelUsed && <span>{msg.modelUsed}</span>}
                      {msg.durationMs != null && <span>{(msg.durationMs / 1000).toFixed(2)}s</span>}
                    </div>
                  )}
                </div>

                {msg.role === 'assistant' && msg.suggestedRule && (
                  <div
                    className="w-full max-w-[85%] rounded-xl p-3"
                    style={{ background: 'var(--raise)', border: '1px solid var(--line-2)' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className="flex items-center gap-1.5 font-medium"
                        style={{ color: 'var(--acc-ink)' }}
                      >
                        <Sparkles size={13} />
                        {msg.ruleApplied ? '已沉淀为策略规则' : '可沉淀为策略规则'}
                      </span>
                      {!msg.ruleApplied && (
                        <button
                          type="button"
                          className="df-btn df-btn-ghost !px-2 !py-0.5 text-xs"
                          disabled={summarizingId === msg.id}
                          onClick={() => void handleSummarizeRule(msg)}
                        >
                          {summarizingId === msg.id ? '提炼中...' : 'AI 精简规则'}
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        className="df-input !py-1.5 text-xs"
                        value={draftRules[msg.id] ?? msg.suggestedRule}
                        disabled={msg.ruleApplied}
                        onChange={(e) =>
                          setDraftRules((prev) => ({ ...prev, [msg.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="df-btn df-btn-primary shrink-0 !py-1.5 text-xs"
                        disabled={msg.ruleApplied}
                        onClick={() => void handleApplyRule(msg)}
                      >
                        {msg.ruleApplied ? (
                          <>
                            <Check size={13} />
                            已写入
                          </>
                        ) : (
                          '写入策略'
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {streamingText !== null && (
              <div className="flex items-start">
                <div
                  className="max-w-[85%] rounded-xl px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--acc)',
                    color: 'var(--t1)',
                  }}
                >
                  {streamingText || '正在生成...'}
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-5 pb-4 pt-2">
          <div
            className="mx-auto max-w-3xl rounded-xl p-2.5"
            style={{ background: 'var(--surface)', border: '1px solid var(--line-2)' }}
          >
            {pendingImagePath && (
              <div className="mb-2 flex items-center gap-2 px-1">
                <img
                  src={getAttachmentUrl(pendingImagePath)}
                  alt="待发送样图"
                  className="h-14 w-14 rounded-lg object-cover"
                  style={{ border: '1px solid var(--line-2)' }}
                />
                <button
                  type="button"
                  className="df-btn df-btn-ghost !p-1"
                  onClick={() => setPendingImagePath(null)}
                  aria-label="移除图片"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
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
              <button
                type="button"
                className="df-btn df-btn-ghost !p-2"
                title="上传样图"
                disabled={uploadingImage || sending}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus size={17} />
              </button>
              <textarea
                rows={2}
                className="w-full resize-none bg-transparent px-1 py-1.5 text-[13.5px] outline-none"
                style={{ color: 'var(--t1)' }}
                placeholder="输入试跑指令或纠偏反馈（Enter 发送，Shift+Enter 换行）..."
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
              />
              <button
                type="button"
                className="df-btn df-btn-primary !px-3 !py-2"
                disabled={sending || (!inputText.trim() && !pendingImagePath)}
                onClick={() => void handleSend()}
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Collapsible Strategy Config Panel */}
      {configOpen && (
        <aside
          className="flex w-[360px] shrink-0 flex-col overflow-y-auto p-4"
          style={{ background: 'var(--side)', borderLeft: '1px solid var(--line)' }}
        >
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--t3)' }}
            >
              策略配置
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--t3)' }}>
                {saveState === 'saving' ? '保存中...' : saveState === 'saved' ? '已自动保存' : ''}
              </span>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                title="复制策略"
                onClick={() => void handleDuplicate()}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="df-btn df-btn-ghost !p-1.5"
                title="删除策略"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 size={14} style={{ color: 'var(--bad)' }} />
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3.5">
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--t2)' }}>
                策略名称
                <input
                  className="df-input mt-1"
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
              </label>
            </div>

            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--t2)' }}>
                简短说明
                <input
                  className="df-input mt-1"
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
              </label>
            </div>

            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--t2)' }}>
                默认模型端点
                <select
                  className="df-select mt-1"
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
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <div
                className="mb-1.5 flex items-center justify-between text-xs"
                style={{ color: 'var(--t2)' }}
              >
                <span>挂载技能 ({skillIds.length})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {skills.length === 0 && (
                  <span className="text-xs" style={{ color: 'var(--t3)' }}>
                    暂无可用技能
                  </span>
                )}
                {skills.map((sk) => {
                  const active = skillIds.includes(sk.id)
                  return (
                    <div
                      key={sk.id}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
                      style={{
                        background: active ? 'var(--acc-soft)' : 'var(--surface)',
                        border: `1px solid ${active ? 'var(--acc)' : 'var(--line)'}`,
                        color: active ? 'var(--acc-ink)' : 'var(--t2)',
                      }}
                    >
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-left text-inherit"
                        onClick={() => handleToggleSkill(sk.id)}
                      >
                        {sk.id}
                      </button>
                      <button
                        type="button"
                        className="ml-0.5 cursor-pointer border-0 bg-transparent p-0 text-[10px] text-inherit opacity-65 hover:opacity-100"
                        title={`在技能库中编辑 ${sk.id}`}
                        onClick={() => onOpenSkill(sk.id)}
                      >
                        ↗
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-1 flex-col">
              <label className="mb-1 block text-xs" style={{ color: 'var(--t2)' }}>
                系统提示词 (Markdown)
                <textarea
                  rows={14}
                  className="df-textarea mt-1 text-xs"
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
              </label>
            </div>
          </div>
        </aside>
      )}

      <ConfirmModal
        open={deleteOpen}
        title="删除策略"
        description={`确定要删除策略「${name || strategy.name}」吗？该操作无法撤销。`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  )
}
