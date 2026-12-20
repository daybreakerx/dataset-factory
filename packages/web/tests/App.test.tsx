import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App.js'
import { getAttachmentUrl } from '../src/api.js'

function mockJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Dataset Factory v2 Web Shell (M3)', () => {
  beforeEach(() => {
    window.localStorage.clear()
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
        return mockJsonResponse({})
      }),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('builds safe session attachment URLs matching server routes', () => {
    expect(getAttachmentUrl('ses_1/sample photo.png')).toBe(
      '/api/sessions/ses_1/attachments/sample%20photo.png',
    )
  })

  it('renders strategy workbench with attachment preview, switches to skill library and settings, and toggles theme', async () => {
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

    // Open Skill Library from sidebar bottom
    fireEvent.click(screen.getByText('技能库'))
    await waitFor(() => {
      expect(screen.getByDisplayValue('# 详细描述规范')).toBeInTheDocument()
    })

    // Open Settings page and check endpoint + data directory
    fireEvent.click(screen.getByText('设置'))
    await waitFor(() => {
      expect(screen.getByText('SiliconFlow')).toBeInTheDocument()
      expect(screen.getByText('/tmp/mock-home')).toBeInTheDocument()
    })
  })
})
