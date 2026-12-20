import { expect, test } from '@playwright/test'

test.describe('Dataset Factory v2 Browser Smoke E2E', () => {
  test('renders main workbench shell, switches stages, and toggles theme', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByText('Dataset Factory')).toBeVisible()

    // Toggle theme dark <-> light
    const app = page.locator('.app')
    await expect(app).toHaveAttribute('data-theme', 'dark')
    await page.getByTitle('切换主题').click()
    await expect(app).toHaveAttribute('data-theme', 'light')

    // Navigate across primary stages
    await page.getByRole('button', { name: '标注' }).click()
    await expect(page.getByText('工作空间')).toBeVisible()

    await page.getByRole('button', { name: '评估' }).click()
    await expect(page.getByText('工作空间')).toBeVisible()

    await page.getByRole('button', { name: '技能库' }).click()
    await expect(page.getByText('管理跨策略复用的多文件技能文档与参考样例。')).toBeVisible()

    await page.getByRole('button', { name: '设置' }).click()
    await expect(page.getByText('模型端点')).toBeVisible()
  })
})
