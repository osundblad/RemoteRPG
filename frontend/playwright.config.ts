import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against a running stack: start the backend (`./mvnw spring-boot:test-run`) and
 * `ng serve`, then `npm run e2e`. Set E2E_BASE_URL to test a different deployment. CiJobsTests holds the settings as
 * they are.
 */
export default defineConfig({
  testDir: './e2e',
  // The workers share out single tests rather than whole files, as most are in two (board.spec.ts, board-maps.spec.ts).
  // No test needs another: those on the board each make a campaign of their own, in browsers of their own.
  fullyParallel: true,
  // A test.only left behind would leave out all the others, and the CI would pass without them.
  forbidOnly: !!process.env['CI'],
  // The CI's two parts, each on a machine of its own: what people do on the board, and all the others, whatever their
  // files: the board's maps (board-maps.spec.ts) and the other pages. Each takes about as long.
  projects: [
    { name: 'board', testMatch: '**/board.spec.ts' },
    { name: 'rest', testIgnore: '**/board.spec.ts' },
  ],
  // Each test with its time, in the CI too, where it would print a dot for each.
  reporter: 'list',
  // Twice what the longest test took on the CI's slowest machines (60 s), so that a slow one does not fail it.
  timeout: 120_000,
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
