import { expect, test } from '@playwright/test'

test.describe('Dataset Factory v2 Browser Smoke E2E', () => {
  test('renders main workbench shell, switches stages, and toggles theme', async ({ page }) => {
    await page.goto('/')

    const side = page.locator('aside.side')
    await expect(side.getByText('Dataset Factory')).toBeVisible()

    // Toggle theme dark <-> light
    const app = page.locator('.app')
    await expect(app).toHaveAttribute('data-theme', 'dark')
    await page.getByTitle('切换主题').click()
    await expect(app).toHaveAttribute('data-theme', 'light')

    // Skill Library is docked at sidebar bottom on Strategy page
    await side.getByRole('button', { name: '技能库' }).click()
    await expect(page.getByText('多个策略可共用同一份写作规范。')).toBeVisible()

    // Navigate across primary stages
    await side.getByRole('button', { name: '打标' }).click()
    await expect(page.getByText('还没有关联工作目录')).toBeVisible()

    await side.getByRole('button', { name: '评测' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '评测' })).toBeVisible()

    await side.getByRole('button', { name: '设置' }).click()
    await expect(page.getByRole('heading', { name: '模型端点' })).toBeVisible()
  })
})
