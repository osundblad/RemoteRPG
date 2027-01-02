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

/*
 * jsdom's own answers to two things only a real browser knows. Its screen is 1024 pixels wide, so a page would show its
 * layout for narrow windows: without matchMedia it shows the wide one, and a test of another stubs it. And it has no
 * pointer that is down, so it refuses to capture the one of a drag a test makes up.
 */
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: undefined,
});
Element.prototype.setPointerCapture = () => undefined;
