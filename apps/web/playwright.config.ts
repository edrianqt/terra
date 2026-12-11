import { defineConfig, devices } from '@playwright/test';

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: process.env.E2E_BASE_URL?.startsWith('https') ? '' : 'localhost,127.0.0.1' } : undefined;
const gl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export default defineConfig({
  testDir: '../../tests/e2e',
  outputDir: '../../test-results',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100', trace: 'retain-on-failure', launchOptions: { args: gl, proxy } },
  projects: [
    { name: 'desktop-1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablet-768', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'mobile-390', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npx next start -p 3100',
    url: 'http://localhost:3100/about',
    reuseExistingServer: true,
    timeout: 60_000,
    env: { NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  },
});
