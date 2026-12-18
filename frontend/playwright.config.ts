import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against a running stack: start the backend (`./mvnw spring-boot:test-run`) and
 * `ng serve`, then `npm run e2e`. Set E2E_BASE_URL to test a different deployment.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    screenshot: 'only-on-failure',
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4200',
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
});
