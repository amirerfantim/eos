// Unit tests (pure logic). Kept separate from vite.config.ts so the PWA plugin
// and dev proxy don't load in tests. Browser tests live in e2e/ (Playwright).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Fixed zone so local-date math is deterministic everywhere (CI = UTC).
    env: { TZ: 'Europe/Berlin' },
  },
})
