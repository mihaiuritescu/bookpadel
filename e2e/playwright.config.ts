import { defineConfig, devices } from '@playwright/test';

// The phone is for what looks or works differently on a small screen. The rest behaves the same on both,
// so it runs once, on the desktop.
const ON_PHONE = /(accounts|bookings|clubs|club-scroll|favourites|loading|navigation|payments|social)\.spec\.ts/;

export default defineConfig({
  testDir: '.',
  outputDir: './results',
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
  globalSetup: './prepare.ts',
  globalTeardown: './cleanup.ts',
  use: { baseURL: 'http://localhost:5173', locale: 'ro-RO', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: ON_PHONE },
  ],
});
