import { defineConfig, devices } from '@playwright/test';

// E2E tests run against the production build (vite preview) at the GitHub Pages sub-path.
// BACKEND=local runs the same build wired to a local PostgREST + PostgreSQL (see tests/local-backend).
const PORT = Number(process.env.PW_PORT || 4173);
export default defineConfig({
  testDir: './tests',
  testMatch: process.env.BACKEND === 'local' ? /backend\.spec\.js/ : /(?<!backend)\.spec\.js$/,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: process.env.BACKEND !== 'local',
  workers: process.env.BACKEND === 'local' ? 1 : 4,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  globalSetup: './tests/global-setup.js',
  use: {
    baseURL: `http://localhost:${PORT}/furoclavcoxtour/`,
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
  projects: process.env.BACKEND === 'local' ? [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ] : [
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: process.env.BACKEND === 'local' ? [
    { command: 'node tests/local-backend/server.mjs', url: 'http://localhost:54321/rest/v1/', reuseExistingServer: false, timeout: 120_000, ignoreHTTPSErrors: true },
    { command: `npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`, url: `http://localhost:${PORT}/furoclavcoxtour/`, reuseExistingServer: false, timeout: 60_000 },
  ] : {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/furoclavcoxtour/`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
