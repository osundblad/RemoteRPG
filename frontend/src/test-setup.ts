import { beforeEach } from 'vitest';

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
