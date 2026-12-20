import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.DSF_E2E_URL ?? 'http://127.0.0.1:5731',
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
})
