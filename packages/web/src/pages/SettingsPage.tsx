import { Copy, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { type EndpointItem, apiClient, parseJson } from '../api.js'
import { ConfirmModal } from '../components/ConfirmModal.js'

interface SettingsPageProps {
  endpoints: EndpointItem[]
  dataDir: string
  onRefreshEndpoints: () => Promise<void>
  onToast: (kind: 'info' | 'ok' | 'bad', message: string) => void
}

interface EndpointFormState {
  name: string
  baseUrl: string
  model: string
  apiKey: string
  concurrency: number
  timeoutSec: number
}

const EMPTY_FORM: EndpointFormState = {
  name: '',
  baseUrl: 'https://api.openai.com/v1',
  model: '',
  apiKey: '',
  concurrency: 4,
  timeoutSec: 60,
}

export function SettingsPage({
  endpoints,
  dataDir,
  onRefreshEndpoints,
  onToast,
}: SettingsPageProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState<EndpointFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<EndpointItem | null>(null)

  const openAdd = () => {
    setExpandedId(null)
    setForm(EMPTY_FORM)
    setAdding(true)
  }

  const toggleExpand = (ep: EndpointItem) => {
    setAdding(false)
    if (expandedId === ep.id) {
      setExpandedId(null)
      return
    }
    setForm({
      name: ep.name,
      baseUrl: ep.baseUrl,
      model: ep.model,
      apiKey: '',
      concurrency: ep.concurrency,
      timeoutSec: ep.timeoutSec,
    })
    setExpandedId(ep.id)
  }

  const handleSave = async (epId: string | null) => {
    if (!form.name.trim() || !form.baseUrl.trim() || !form.model.trim()) {
      onToast('bad', '请填写名称、模型 ID 和 Base URL')
      return
    }
    setSaving(true)
    try {
      if (epId) {
        const payload: Record<string, unknown> = {
          name: form.name.trim(),
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          concurrency: Number(form.concurrency) || 4,
          timeoutSec: Number(form.timeoutSec) || 60,
        }
        if (form.apiKey.trim()) payload.apiKey = form.apiKey.trim()
        const res = await apiClient.endpoints[':id'].$patch({
          param: { id: epId },
          json: payload,
        })
        await parseJson(res)
        setExpandedId(null)
        onToast('ok', '已保存')
      } else {
        const res = await apiClient.endpoints.$post({
          json: {
            name: form.name.trim(),
            baseUrl: form.baseUrl.trim(),
            model: form.model.trim(),
            apiKey: form.apiKey.trim() || undefined,
            concurrency: Number(form.concurrency) || 4,
            timeoutSec: Number(form.timeoutSec) || 60,
          },
        })
        await parseJson(res)
        setAdding(false)
        onToast('ok', '已添加模型端点')
      }
      await onRefreshEndpoints()
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '保存端点失败')
    } finally {
      setSaving(false)
    }
  }

  const handleSetDefault = async (id: string) => {
    try {
      const res = await apiClient.endpoints[':id'].default.$post({ param: { id } })
      await parseJson(res)
      await onRefreshEndpoints()
      onToast('ok', '已设为默认端点')
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '设置默认失败')
    }
  }

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      const res = await apiClient.endpoints[':id'].test.$post({ param: { id } })
      const data = await parseJson<{ ok: boolean; latencyMs: number; message: string }>(res)
      if (data.ok) {
        onToast('ok', `连接成功 · ${data.latencyMs}ms`)
      } else {
        onToast('bad', `连接失败：${data.message}`)
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '测试连接失败')
    } finally {
      setTestingId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      const res = await apiClient.endpoints[':id'].$delete({ param: { id: target.id } })
      await parseJson(res)
      if (expandedId === target.id) setExpandedId(null)
      await onRefreshEndpoints()
      onToast('ok', `已删除端点「${target.name}」`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除端点失败')
    }
  }

  const handleCopyDataDir = async () => {
    if (!dataDir) return
    try {
      await navigator.clipboard.writeText(dataDir)
      onToast('ok', '已复制数据目录路径')
    } catch {
      onToast('bad', '复制失败')
    }
  }

  return (
    <div className="wrap fade !max-w-[760px]">
      <h1 className="text-[28px] font-semibold tracking-tight">设置</h1>

      <div className="mt-10 flex items-baseline gap-3">
        <h2 className="flex-1 text-[16px] font-semibold">模型端点</h2>
        <button type="button" className="btn btn-sm" onClick={openAdd}>
          <Plus className="h-3.5 w-3.5" />
          <span>添加</span>
        </button>
      </div>
      <div className="muted mt-1 text-[13px]">
        打标和评测时调用的模型。密钥只保存在本机 0600 密钥文件，不会显示或写进日志。
      </div>

      <div className="mt-4 space-y-2">
        {adding && (
          <div className="fade rounded-xl bg-[var(--hover)] p-4">
            <div className="mb-3 text-[13.5px] font-medium">新增模型端点</div>
            <div className="grid grid-cols-2 gap-3">
              <input
                className="inp"
                placeholder="名称，如 SiliconFlow"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <input
                className="inp"
                placeholder="模型 ID，如 Qwen/Qwen2.5-VL-72B-Instruct"
                value={form.model}
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              />
              <input
                className="inp col-span-2"
                placeholder="Base URL (OpenAI Compatible)"
                value={form.baseUrl}
                onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
              />
              <input
                type="password"
                className="inp col-span-2"
                placeholder="API Key (sk-...)"
                value={form.apiKey}
                onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
              />
              <div>
                <label className="label" htmlFor="add-ep-conc">
                  并发数
                </label>
                <input
                  id="add-ep-conc"
                  type="number"
                  min={1}
                  max={32}
                  className="inp tnum"
                  value={form.concurrency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, concurrency: Number(e.target.value) || 1 }))
                  }
                />
              </div>
              <div>
                <label className="label" htmlFor="add-ep-timeout">
                  超时（秒）
                </label>
                <input
                  id="add-ep-timeout"
                  type="number"
                  min={5}
                  max={600}
                  className="inp tnum"
                  value={form.timeoutSec}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, timeoutSec: Number(e.target.value) || 60 }))
                  }
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2 pt-1">
                <button type="button" className="btn btn-sm" onClick={() => setAdding(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-pri btn-sm"
                  disabled={saving}
                  onClick={() => void handleSave(null)}
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </div>
        )}

        {endpoints.length === 0 && !adding && (
          <div className="muted rounded-xl bg-[var(--hover)] py-10 text-center text-[13.5px]">
            还没有模型端点，点击右上角「添加」配置一个。
          </div>
        )}

        {endpoints.map((ep) => {
          const isOpen = expandedId === ep.id
          return (
            <div key={ep.id} className="rounded-xl bg-[var(--hover)]">
              <div className="flex h-14 items-center gap-3 px-4">
                <button
                  type="button"
                  className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2 ${
                    ep.isDefault ? 'border-[var(--acc)]' : 'border-[var(--line-2)]'
                  }`}
                  title="设为默认"
                  onClick={() => void handleSetDefault(ep.id)}
                >
                  {ep.isDefault && <span className="h-2 w-2 rounded-full bg-[var(--acc)]" />}
                </button>
                <span className="min-w-0 flex-1 truncate">
                  <span>{ep.name}</span>
                  <span className="muted ml-2 text-[13px]">{ep.model}</span>
                </span>
                {!ep.hasApiKey && (
                  <span className="text-[12.5px] text-[var(--warn)]">未配置密钥</span>
                )}
                <button
                  type="button"
                  className="btn btn-text btn-sm"
                  onClick={() => toggleExpand(ep)}
                >
                  {isOpen ? '收起' : '编辑'}
                </button>
              </div>

              {isOpen && (
                <div className="fade grid grid-cols-2 gap-3 px-4 pb-4">
                  <input
                    className="inp"
                    placeholder="名称"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                  <input
                    className="inp"
                    placeholder="模型 ID"
                    value={form.model}
                    onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                  />
                  <input
                    className="inp col-span-2"
                    placeholder="Base URL"
                    value={form.baseUrl}
                    onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                  />
                  <input
                    type="password"
                    className="inp col-span-2"
                    placeholder={
                      ep.hasApiKey ? 'API Key（已保存，留空保持不变）' : 'API Key（sk-...）'
                    }
                    value={form.apiKey}
                    onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
                  />
                  <div>
                    <label className="label" htmlFor={`conc-${ep.id}`}>
                      并发数
                    </label>
                    <input
                      id={`conc-${ep.id}`}
                      type="number"
                      min={1}
                      max={32}
                      className="inp tnum"
                      value={form.concurrency}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, concurrency: Number(e.target.value) || 1 }))
                      }
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`timeout-${ep.id}`}>
                      超时（秒）
                    </label>
                    <input
                      id={`timeout-${ep.id}`}
                      type="number"
                      min={5}
                      max={600}
                      className="inp tnum"
                      value={form.timeoutSec}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, timeoutSec: Number(e.target.value) || 60 }))
                      }
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      className="btn btn-text btn-sm !text-[var(--bad)]"
                      onClick={() => setDeleteTarget(ep)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>删除</span>
                    </button>
                    <div className="flex-1" />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={testingId === ep.id}
                      onClick={() => void handleTest(ep.id)}
                    >
                      {testingId === ep.id ? '测试中…' : '测试连接'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-pri btn-sm"
                      disabled={saving}
                      onClick={() => void handleSave(ep.id)}
                    >
                      {saving ? '保存中…' : '保存'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="mt-12">
        <h2 className="text-[16px] font-semibold">数据</h2>
      </div>
      <div className="mt-4 divide-y divide-[var(--line)] rounded-xl bg-[var(--hover)]">
        <div className="flex h-14 items-center gap-3 px-4">
          <span className="min-w-0 flex-1 truncate">
            <span>数据目录</span>
            <span className="muted mono ml-3 text-[13px]">{dataDir || '加载中…'}</span>
          </span>
          {dataDir && (
            <button
              type="button"
              className="btn btn-text btn-sm"
              onClick={() => void handleCopyDataDir()}
            >
              <Copy className="h-3.5 w-3.5" />
              <span>复制路径</span>
            </button>
          )}
        </div>
      </div>

      <div className="muted mt-10 text-[12.5px]">
        技能库已整合到「策略」页侧栏底部，可直接新建与编辑。
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`删除端点「${deleteTarget?.name ?? ''}」？`}
        description="会同时移除本机保存的该端点密钥。此操作不可撤销。"
        confirmLabel="删除"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
