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

/** The numbers in a command's output, one a line: the process ids pgrep and lsof print. */
function ids(output) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
}

/**
 * The process ids of this user's development backends, for --replace: each spring-boot:test-run (the Maven wrapper and
 * Maven, which stops the backend it started when it stops) and what listens on port 8082. Not on Windows.
 */
export function backendProcesses(run = spawnSync, user = process.getuid?.()) {
  const found = new Set();
  const testRuns = run('pgrep', ['-u', String(user), '-f', 'spring-boot:test-run'], {
    encoding: 'utf8',
  });
  if (testRuns.status === 0) ids(testRuns.stdout).forEach((id) => found.add(id));
  const listening = run('lsof', ['-t', '-a', '-u', String(user), '-iTCP:8082', '-sTCP:LISTEN'], {
    encoding: 'utf8',
  });
  if (listening.status === 0) ids(listening.stdout).forEach((id) => found.add(id));
  found.delete(process.pid);
  return [...found];
}

/** Whether the process is still there. */
function alive(id, kill) {
  try {
    kill(id, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * Asks the processes to stop, as Ctrl+C would (never killed outright: a backend stopped as planned writes the play
 * state it has not written yet), and waits until they have, up to waitMs. Gives the ids still running then.
 */
export async function stopProcesses(
  processes,
  {
    kill = process.kill,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    waitMs = 60_000,
  } = {},
) {
  for (const id of processes) {
    try {
      kill(id, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  for (let waited = 0; ; waited += 500) {
    const left = processes.filter((id) => alive(id, kill));
    if (left.length === 0 || waited >= waitMs) return left;
    await sleep(500);
  }
}

/** The options of npm run dev:local, as typed after its --, or without it: npm keeps those in npm_config_* then. */
const OPTIONS = ['--replace', '--sign-in'];

/**
 * What npm run dev:local is asked for: --replace (stop another development backend first) and --sign-in (the
 * made-up users of the dev-sign-in profile, see README), from the arguments after -- or, typed without the --, from
 * the npm_config_* variables npm turns them into. An error names arguments it does not know.
 */
export function devLocalOptions(args, env = {}) {
  const unknown = args.filter((arg) => !OPTIONS.includes(arg));
  if (unknown.length > 0) {
    return { error: `Unknown ${unknown.join(' ')}; the options are ${OPTIONS.join(' and ')}.` };
  }
  const given = (option) =>
    args.includes(option) || env[`npm_config_${option.slice(2).replace('-', '_')}`] === 'true';
  return { replace: given('--replace'), signIn: given('--sign-in') };
}

/** Maven's arguments for the development backend on port 8082, with the made-up users' sign-in when asked for. */
export function backendArgs(signIn) {
  return [
    'spring-boot:test-run',
    '-Dspring-boot.run.arguments=--server.port=8082',
    ...(signIn ? ['-Dspring-boot.run.profiles=dev-sign-in'] : []),
  ];
}
