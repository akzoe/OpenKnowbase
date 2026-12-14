import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

// The Ubuntu runner migrates, seeds and starts the preview before running these journeys.
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3451'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH

// Keep rendered verification codes out of the automatic failure prompt.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1'

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  // The seeded accounts share a D1 database. Never retry a partially paid order.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    actionTimeout: 15_000,
    launchOptions: executablePath ? { executablePath } : {},
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
})
