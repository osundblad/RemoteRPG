import { spawnSync } from 'node:child_process';

const windows = process.platform === 'win32';

/** Whether a development backend answers on the port of this machine. */
async function answers(port) {
  try {
    await fetch(`http://localhost:${port}/api/auth/status`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Why another development backend may be running, or null: another of these on port 8082, or a spring-boot:test-run
 * on any port (port 8080 may be Docker's, which is why this script exists). A second one on the reused database
 * container would delete the first one's data when it starts (its startup cleanup keeps only the "stable" campaigns).
 */
export async function otherBackend() {
  if (await answers(8082)) return 'a backend answers on http://localhost:8082';
  if (!windows) {
    const found = spawnSync('pgrep', ['-f', 'spring-boot:test-run'], { encoding: 'utf8' });
    if (found.status === 0) {
      return `spring-boot:test-run is running (process ${found.stdout.trim().split('\n').join(', ')})`;
    }
  }
  return null;
}
