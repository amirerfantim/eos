// Browser (end-to-end) tests. They drive the real production build against a
// real backend and database — a separate, throwaway one (port 8011, database
// eos_e2e), never the dev app's data. See e2e/README.md.
import { defineConfig, devices } from '@playwright/test'

const API = process.env.E2E_API ?? 'http://localhost:8011'
const PORT = 5174

export default defineConfig({
  testDir: './e2e',
  // One shared database → run tests one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: 'Europe/Berlin',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, browserName: 'chromium' },
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
  ],
  webServer: {
    command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { VITE_PROXY_TARGET: API },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
