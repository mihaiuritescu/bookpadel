import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  outputDir: './results',
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
  globalTeardown: './cleanup.ts',
  use: { baseURL: 'http://localhost:5173', locale: 'ro-RO', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
