import { beforeEach, vi } from 'vitest';

/*
 * Every test may take 30 s rather than Vitest's 5. Drawing whole roofs, buildings and carpets at full size takes about
 * 5 s on CI with coverage, so those tests timed out there one after another; a test that hangs still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

/*
 * Runs before every spec file (angular.json's test setupFiles). The specs share one browser environment per worker
 * (the unit-test builder runs Vitest without isolation), so what one test left in storage is read by tests in later
 * files: a shortcut set in one file changed the key another file's tooltips name, depending on which files a worker
 * happened to run together. Every test starts with empty storage instead.
 */
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
