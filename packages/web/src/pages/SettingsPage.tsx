import { CheckCircle2, Folder, KeyRound, PlugZap, Plus, Star, Trash2 } from 'lucide-react'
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
  id: string | null
  name: string
  baseUrl: string
  model: string
  apiKey: string
  concurrency: number
  timeoutSec: number
}

const EMPTY_FORM: EndpointFormState = {
  id: null,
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
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<EndpointFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<EndpointItem | null>(null)

  const openCreate = () => {
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  const openEdit = (ep: EndpointItem) => {
    setForm({
      id: ep.id,
      name: ep.name,
      baseUrl: ep.baseUrl,
      model: ep.model,
      apiKey: '',
      concurrency: ep.concurrency,
      timeoutSec: ep.timeoutSec,
    })
    setFormOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim() || !form.baseUrl.trim() || !form.model.trim()) return
    setSaving(true)
    try {
      if (form.id) {
        const payload: Record<string, unknown> = {
          name: form.name.trim(),
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          concurrency: Number(form.concurrency) || 4,
          timeoutSec: Number(form.timeoutSec) || 60,
        }
        if (form.apiKey.trim()) payload.apiKey = form.apiKey.trim()
        const res = await apiClient.endpoints[':id'].$patch({
          param: { id: form.id },
          json: payload,
        })
        await parseJson(res)
        onToast('ok', '已更新模型端点')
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
        onToast('ok', '已新增模型端点')
      }
      setFormOpen(false)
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
        onToast('ok', `连接成功 (${data.latencyMs}ms)`)
      } else {
        onToast('bad', `连接失败：${data.message}`)
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '连通性测试失败')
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
      await onRefreshEndpoints()
      onToast('ok', `已删除端点「${target.name}」`)
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : '删除端点失败')
    }
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>
              模型端点与本地数据
            </h1>
            <p className="mt-1 text-xs" style={{ color: 'var(--t3)' }}>
              API Key 仅保存在本机 0600 权限密钥文件中，不会进入数据库或前端明文回显。
            </p>
          </div>
          <button type="button" className="df-btn df-btn-primary" onClick={openCreate}>
            <Plus size={15} />
            新增端点
          </button>
        </div>

        {formOpen && (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-3.5 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--acc)' }}
          >
            <div className="text-sm font-medium" style={{ color: 'var(--t1)' }}>
              {form.id ? '编辑模型端点' : '新增模型端点'}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs" style={{ color: 'var(--t2)' }}>
                名称
                <input
                  required
                  className="df-input mt-1"
                  placeholder="例如 SiliconFlow"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="text-xs" style={{ color: 'var(--t2)' }}>
                模型 ID
                <input
                  required
                  className="df-input mt-1"
                  placeholder="例如 Qwen/Qwen2.5-VL-72B-Instruct"
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                />
              </label>
            </div>
            <label className="block text-xs" style={{ color: 'var(--t2)' }}>
              Base URL (OpenAI Compatible)
              <input
                required
                type="url"
                className="df-input mt-1"
                value={form.baseUrl}
                onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
              />
            </label>
            <label className="block text-xs" style={{ color: 'var(--t2)' }}>
              API Key {form.id ? '（留空表示保持原有密钥不变）' : ''}
              <input
                type="password"
                className="df-input mt-1"
                placeholder="sk-..."
                value={form.apiKey}
                onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs" style={{ color: 'var(--t2)' }}>
                并发数
                <input
                  type="number"
                  min={1}
                  max={32}
                  className="df-input mt-1"
                  value={form.concurrency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, concurrency: Number(e.target.value) || 1 }))
                  }
                />
              </label>
              <label className="text-xs" style={{ color: 'var(--t2)' }}>
                超时（秒）
                <input
                  type="number"
                  min={5}
                  max={600}
                  className="df-input mt-1"
                  value={form.timeoutSec}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, timeoutSec: Number(e.target.value) || 60 }))
                  }
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="df-btn" onClick={() => setFormOpen(false)}>
                取消
              </button>
              <button type="submit" className="df-btn df-btn-primary" disabled={saving}>
                {saving ? '保存中...' : '保存端点'}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          {endpoints.length === 0 && (
            <div
              className="rounded-xl p-6 text-center text-sm"
              style={{
                background: 'var(--surface)',
                color: 'var(--t3)',
                border: '1px solid var(--line)',
              }}
            >
              尚未配置任何模型端点，请点击右上角「新增端点」。
            </div>
          )}

          {endpoints.map((ep) => (
            <div
              key={ep.id}
              className="flex flex-col justify-between gap-3 rounded-xl p-4 sm:flex-row sm:items-center"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold" style={{ color: 'var(--t1)' }}>
                    {ep.name}
                  </span>
                  {ep.isDefault && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                      style={{ background: 'var(--acc-soft)', color: 'var(--acc-ink)' }}
                    >
                      <CheckCircle2 size={11} />
                      默认
                    </span>
                  )}
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                    style={{
                      background: ep.hasApiKey ? 'var(--ok-soft)' : 'var(--warn-soft)',
                      color: ep.hasApiKey ? 'var(--ok)' : 'var(--warn)',
                    }}
                  >
                    <KeyRound size={11} />
                    {ep.hasApiKey ? '已配置密钥' : '无密钥'}
                  </span>
                </div>
                <div className="truncate text-xs" style={{ color: 'var(--t2)' }}>
                  {ep.model} · {ep.baseUrl}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--t3)' }}>
                  并发 {ep.concurrency} · 超时 {ep.timeoutSec}s
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className="df-btn !py-1 text-xs"
                  disabled={testingId === ep.id}
                  onClick={() => void handleTest(ep.id)}
                >
                  <PlugZap size={13} />
                  {testingId === ep.id ? '测试中...' : '测试连接'}
                </button>
                {!ep.isDefault && (
                  <button
                    type="button"
                    className="df-btn !py-1 text-xs"
                    onClick={() => void handleSetDefault(ep.id)}
                  >
                    <Star size={13} />
                    设为默认
                  </button>
                )}
                <button type="button" className="df-btn !py-1 text-xs" onClick={() => openEdit(ep)}>
                  编辑
                </button>
                <button
                  type="button"
                  className="df-btn df-btn-ghost !p-1.5"
                  title="删除端点"
                  onClick={() => setDeleteTarget(ep)}
                >
                  <Trash2 size={14} style={{ color: 'var(--bad)' }} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <section
          className="rounded-xl p-4"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <div
            className="flex items-center gap-2 text-xs font-semibold"
            style={{ color: 'var(--t2)' }}
          >
            <Folder size={14} />
            本地数据目录
          </div>
          <code className="mt-2 block break-all text-xs" style={{ color: 'var(--t1)' }}>
            {dataDir || '加载中...'}
          </code>
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="删除模型端点"
        description={`确定要删除模型端点「${deleteTarget?.name ?? ''}」及其本地密钥吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
