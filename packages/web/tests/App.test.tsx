import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App.js'
import { getAttachmentUrl, getWorkspaceMediaUrl } from '../src/api.js'

function mockJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const mockEventSources: MockEventSource[] = []

class MockEventSource {
  url: string
  listeners: Record<string, Array<(e: MessageEvent) => void>> = {}
  constructor(url: string) {
    this.url = url
    mockEventSources.push(this)
  }
  emit(type: string, data: unknown) {
    const evt = new MessageEvent(type, { data: JSON.stringify(data) })
    act(() => {
      for (const cb of this.listeners[type] ?? []) cb(evt)
    })
  }
  addEventListener(type: string, cb: (e: MessageEvent) => void) {
    this.listeners[type] = this.listeners[type] ?? []
    this.listeners[type].push(cb)
  }
  close() {}
}

describe('Dataset Factory v2 Web Workbench (v4 visual alignment)', () => {
  let evalRequestCount = 0
  let itemsRequestCount = 0

  beforeEach(() => {
    evalRequestCount = 0
    itemsRequestCount = 0
    mockEventSources.length = 0
    window.localStorage.clear()
    vi.stubGlobal('EventSource', MockEventSource)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/health')) {
          return mockJsonResponse({ ok: true, dataDir: '/tmp/mock-home' })
        }
        if (url.endsWith('/api/endpoints')) {
          return mockJsonResponse({
            items: [
              {
                id: 'ep_1',
                name: 'SiliconFlow',
                baseUrl: 'https://api.siliconflow.cn/v1',
                model: 'Qwen3.5-4B',
                isDefault: true,
                concurrency: 4,
                timeoutSec: 60,
                maxTokens: null,
                temperature: null,
                hasApiKey: true,
              },
            ],
          })
        }
        if (url.endsWith('/api/strategies')) {
          return mockJsonResponse({
            items: [
              {
                id: 'detailed-caption',
                name: '详细自然描述',
                description: '三到五句自然描述',
                endpointId: 'ep_1',
                skillIds: ['detailed-caption'],
                updatedAt: '2026-12-20T00:00:00Z',
                body: '客观描述画面内容。',
              },
            ],
          })
        }
        if (url.endsWith('/api/skills')) {
          return mockJsonResponse({
            items: [
              {
                id: 'detailed-caption',
                description: '长描述写作规范',
                files: ['SKILL.md'],
              },
            ],
          })
        }
        if (url.endsWith('/api/skills/detailed-caption')) {
          return mockJsonResponse({
            id: 'detailed-caption',
            description: '长描述写作规范',
            files: ['SKILL.md'],
            fileContents: { 'SKILL.md': '# 详细描述规范\n' },
          })
        }
        if (url.includes('/api/strategies/detailed-caption/session')) {
          return mockJsonResponse({
            id: 'ses_1',
            strategyId: 'detailed-caption',
            title: '',
            overrideEndpointId: null,
            messages: [
              {
                id: 'msg_1',
                sessionId: 'ses_1',
                role: 'user',
                content: '测试样图',
                imageRelPath: 'ses_1/sample photo.png',
                modelUsed: null,
                durationMs: null,
                suggestedRule: null,
                ruleApplied: false,
                createdAt: '2026-12-20T00:00:00Z',
              },
            ],
          })
        }
        if (url.endsWith('/api/workspaces')) {
          return mockJsonResponse({
            items: [
              {
                id: 'ws_1',
                name: '人像数据集',
                rootPath: '/data/portraits',
                createdAt: '2026-12-20T00:00:00Z',
              },
            ],
          })
        }
        if (url.endsWith('/api/workspaces/ws_1/batches')) {
          return mockJsonResponse({
            items: [
              {
                id: 'bat_1',
                workspaceId: 'ws_1',
                name: '批次 A',
                tag: 'A',
                strategyId: 'detailed-caption',
                strategySnapshot: '客观描述画面内容。',
                status: 'completed',
                createdAt: '2026-12-20T00:00:00Z',
                stats: { total: 2, queued: 0, running: 0, done: 2, failed: 0, missing: 0 },
              },
            ],
          })
        }
        if (url.endsWith('/api/batches/bat_1/items')) {
          itemsRequestCount++
          return mockJsonResponse({
            batch: {
              id: 'bat_1',
              workspaceId: 'ws_1',
              name: '批次 A',
              tag: 'A',
              strategyId: 'detailed-caption',
              strategySnapshot: '客观描述画面内容。',
              status: 'completed',
              createdAt: '2026-12-20T00:00:00Z',
              stats: { total: 2, queued: 0, running: 0, done: 2, failed: 0, missing: 0 },
            },
            items: [
              {
                id: 'item_1',
                batchId: 'bat_1',
                relPath: '001.png',
                mediaType: 'image',
                fileSize: 1024,
                mtimeMs: 1700000000000,
                status: 'done',
                caption: '阳光下的女孩肖像，背景虚化自然。',
                error: null,
                modelUsed: 'Qwen3.5-4B',
                durationMs: 420,
                updatedAt: '2026-12-20T00:00:00Z',
              },
            ],
          })
        }
        if (url.endsWith('/api/workspaces/ws_1/eval')) {
          evalRequestCount++
          return mockJsonResponse({
            config: {
              workspaceId: 'ws_1',
              endpointId: 'ep_1',
              batchIds: ['bat_1'],
              lowScoreThreshold: 2.0,
              flagAnyOnePoint: true,
              updatedAt: '2026-12-20T00:00:00Z',
              dimensions: [
                {
                  id: 'accuracy',
                  name: '内容准确',
                  weight: 1,
                  enabled: true,
                  rubric1: '明显幻觉或漏主体',
                  rubric2: '主体正确但有细节偏差',
                  rubric3: '准确且无幻觉',
                },
              ],
            },
            totalItems: 1,
            scoredItems: 1,
            lowScoreCount: 0,
            pendingReviewCount: 0,
            reviewedCount: 0,
            adoptedCount: 0,
            bestBatchId: 'bat_1',
            weakestDimId: 'accuracy',
            batches: [
              {
                batchId: 'bat_1',
                batchName: '批次 A',
                scoredCount: 1,
                avgScore: 2.6,
                onePointCount: 0,
                threePointRate: 1,
                dimAverages: { accuracy: 2.6 },
              },
            ],
            items: [
              {
                relPath: '001.png',
                isLowScore: false,
                reviewed: false,
                adoptedBatchId: null,
                note: '',
                scoresByBatch: {
                  bat_1: {
                    batchId: 'bat_1',
                    weightedScore: 2.6,
                    dimScores: { accuracy: 3 },
                    hasOnePoint: false,
                    comment: '描述准确细致',
                    modelUsed: 'Qwen3.5-4B',
                  },
                },
              },
            ],
          })
        }
        return mockJsonResponse({})
      }),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('builds safe attachment and workspace media URLs matching server routes', () => {
    expect(getAttachmentUrl('ses_1/sample photo.png')).toBe(
      '/api/sessions/ses_1/attachments/sample%20photo.png',
    )
    expect(getWorkspaceMediaUrl('ws_1', 'sub/01 photo.png', true)).toBe(
      '/api/workspaces/ws_1/media?path=sub%2F01+photo.png&thumb=1',
    )
  })

  it('navigates across Strategy, Skill Library, Labeling, Evaluation, and Settings', async () => {
    const { container } = render(<App />)

    await waitFor(() => {
      expect(screen.getByDisplayValue('详细自然描述')).toBeInTheDocument()
      const img = screen.getByAltText('试跑样图') as HTMLImageElement
      expect(img.getAttribute('src')).toBe('/api/sessions/ses_1/attachments/sample%20photo.png')
    })

    // Toggle theme dark -> light
    const appDiv = container.querySelector('.app')
    expect(appDiv).toHaveAttribute('data-theme', 'dark')
    fireEvent.click(screen.getByTitle('切换主题'))
    expect(appDiv).toHaveAttribute('data-theme', 'light')

    // Open Skill Library from Strategy sidebar bottom (v4 behavior)
    fireEvent.click(screen.getByText('技能库'))
    await waitFor(() => {
      expect(screen.getByDisplayValue('# 详细描述规范')).toBeInTheDocument()
    })

    // Switch to Labeling tab (Skill Library entry hidden outside Strategy page)
    fireEvent.click(screen.getByRole('button', { name: '打标' }))
    await waitFor(() => {
      expect(screen.getByText('001.png')).toBeInTheDocument()
    })
    const sidebar = container.querySelector('aside') as HTMLElement
    expect(within(sidebar).queryByText('技能库')).not.toBeInTheDocument()

    // Clicking a minimalist tile opens the slide-over drawer with its caption
    fireEvent.click(screen.getByText('001.png'))
    await waitFor(() => {
      expect(screen.getByDisplayValue('阳光下的女孩肖像，背景虚化自然。')).toBeInTheDocument()
    })

    // Switch to Evaluation tab
    fireEvent.click(screen.getByRole('button', { name: '评测' }))
    await waitFor(() => {
      expect(screen.getAllByText(/2\.60/).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/3 分率 100%/).length).toBeGreaterThan(0)
    })

    // Open Settings page and check endpoint + data directory
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    await waitFor(() => {
      expect(screen.getByText('SiliconFlow')).toBeInTheDocument()
      expect(screen.getByText('/tmp/mock-home')).toBeInTheDocument()
    })

    // Return to Strategy page and verify keep-alive preserves draft input
    fireEvent.click(screen.getByRole('button', { name: '策略' }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('详细自然描述')).toBeVisible()
    })
    const composer = screen.getByPlaceholderText('告诉模型怎么改，例如：颜色写得更具体一些')
    fireEvent.change(composer, { target: { value: '保留未发送的草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '策略' }))
    expect(composer).toHaveValue('保留未发送的草稿')
  })

  it('refreshes keep-alive Labeling and Evaluation data when returning to the page', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByDisplayValue('详细自然描述')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '打标' }))
    await waitFor(() => {
      expect(screen.getByText('001.png')).toBeInTheDocument()
    })
    const itemsBefore = itemsRequestCount
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '打标' }))
    await waitFor(() => {
      expect(itemsRequestCount).toBeGreaterThan(itemsBefore)
    })

    fireEvent.click(screen.getByRole('button', { name: '评测' }))
    await waitFor(() => {
      expect(screen.getAllByText(/2\.60/).length).toBeGreaterThan(0)
    })
    const evalBefore = evalRequestCount
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '评测' }))
    await waitFor(() => {
      expect(evalRequestCount).toBeGreaterThan(evalBefore)
    })
  })

  it('renders live streaming reasoning/caption in LabelingPage drawer and collapsible persisted reasoning when done', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByDisplayValue('详细自然描述')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '打标' }))
    await waitFor(() => {
      expect(screen.getByText('001.png')).toBeInTheDocument()
    })

    // Open detail drawer for 001.png
    fireEvent.click(screen.getByText('001.png'))
    await waitFor(() => {
      expect(screen.getByDisplayValue('阳光下的女孩肖像，背景虚化自然。')).toBeInTheDocument()
    })

    const es = mockEventSources.at(-1)
    expect(es).toBeDefined()

    // Simulate item_started -> item_delta (reasoning + caption) -> item_done
    es?.emit('item_started', { itemId: 'item_1', relPath: '001.png' })
    await waitFor(() => {
      expect(screen.getByText('正在生成描述…')).toBeInTheDocument()
    })

    es?.emit('item_delta', {
      itemId: 'item_1',
      relPath: '001.png',
      reasoningDelta: '先分析主体光影。',
    })
    await waitFor(() => {
      expect(screen.getByText('正在思考…')).toBeInTheDocument()
      expect(screen.getByText('先分析主体光影。')).toBeInTheDocument()
    })

    es?.emit('item_delta', {
      itemId: 'item_1',
      relPath: '001.png',
      captionDelta: '柔和自然光下的人像特写。',
    })
    await waitFor(() => {
      expect(screen.getByText('柔和自然光下的人像特写。')).toBeInTheDocument()
    })

    es?.emit('item_done', {
      itemId: 'item_1',
      relPath: '001.png',
      caption: '柔和自然光下的人像特写。',
      reasoning: '先分析主体光影。',
      reasoningMs: 1400,
      modelUsed: 'Qwen3.5-4B',
      durationMs: 2600,
    })

    await waitFor(() => {
      expect(screen.getByText('思考过程 · 1.4s')).toBeInTheDocument()
    })
    // Collapsed by default when done, expands on click
    expect(screen.queryByText('先分析主体光影。')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('思考过程 · 1.4s'))
    expect(screen.getByText('先分析主体光影。')).toBeInTheDocument()
  })
})
