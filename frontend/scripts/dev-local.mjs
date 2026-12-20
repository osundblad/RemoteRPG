import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  backendArgs,
  backendEnv,
  backendProcesses,
  browserUrl,
  devLocalOptions,
  openCommand,
  otherBackend,
  stopProcesses,
  withoutKey,
} from './dev-backends.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// The script lies in frontend/scripts; Angular runs in frontend, Maven in the repository's root.
const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(frontend, '..');
const windows = process.platform === 'win32';
const children = [];
let stopping = false;

function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null) continue;
    try {
      // Each tool runs in its own process group so its JVM/Node children stop with it too.
      process.kill(windows ? child.pid : -child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

function start(command, args, cwd, label, env = process.env) {
  const child = spawn(command, args, {
    cwd,
    env,
    detached: !windows,
    // On Windows mvnw.cmd and npm are batch files, which only a shell runs.
    shell: windows,
    stdio: 'inherit',
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`${label} failed to start:`, error);
    stop();
    process.exitCode = 1;
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`${label} stopped${signal ? ` (${signal})` : ` with exit code ${code}`}.`);
    process.exitCode = code || 1;
    stop();
  });
}

// --replace stops another development backend of this user first, as Ctrl+C would; without it the script will not
// start while one runs. The backend has the made-up users to sign in as (README, "Signing in during development"),
// unless --open asks for the server where anybody may host and nobody signs in. Once both answer, the browser opens
// on the page to choose one, or with --sign-in=<who> signed in as that one.
const options = devLocalOptions(process.argv.slice(2), process.env);
if (options.error) {
  console.error(options.error);
  process.exit(1);
}
let other = await otherBackend();
if (other && options.replace) {
  if (windows) {
    console.error(
      `Not starting: ${other}, and --replace cannot stop it on Windows. Stop it first.`,
    );
    process.exit(1);
  }
  const running = backendProcesses();
  console.log(
    `Stopping ${other} (process ${running.join(', ') || 'of another user, left alone'})...`,
  );
  const left = await stopProcesses(running);
  if (left.length > 0) {
    console.error(`Not starting: process ${left.join(', ')} has not stopped within a minute.`);
    process.exit(1);
  }
  other = await otherBackend();
}
if (other) {
  console.error(
    `Not starting: ${other}. Stop it first, or run npm run dev:local -- --replace to stop it; a second development`,
  );
  console.error(
    'backend on the same database would delete what the first one is using (see README, "Development data").',
  );
  process.exit(1);
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', () => stop());

console.log('Starting backend on http://localhost:8082 and Angular on http://localhost:4200');
if (options.signIn) {
  console.log(
    'With the made-up users: sign in as one at http://localhost:4200/api/auth/dev (or Development sign-in on the home page).',
  );
} else {
  console.log(
    'Open: anybody may create a game, and nobody signs in (without --open: the made-up users).',
  );
}
// The run's key: the sign-in page sends a made-up user's form itself only from the address with it, which this
// script opens, never from a link made elsewhere.
const key = randomBytes(16).toString('hex');
start(
  resolve(root, windows ? 'mvnw.cmd' : 'mvnw'),
  backendArgs(options.signIn),
  root,
  'Backend',
  backendEnv(options.signIn, key),
);
start(
  'npm',
  ['run', 'start', '--', '--proxy-config', 'proxy.local.conf.json'],
  frontend,
  'Angular',
);
const opening = browserUrl(options, key);
if (opening) {
  void openWhenUp(opening);
}

/** Waits until the backend answers through Angular's proxy, then opens the browser at the URL. */
async function openWhenUp(url) {
  for (let tries = 0; tries < 300 && !stopping; tries++) {
    try {
      const answer = await fetch('http://localhost:4200/api/auth/status', {
        signal: AbortSignal.timeout(1500),
      });
      if (answer.ok) {
        const [command, args] = openCommand(process.platform, url);
        console.log(`Opening ${withoutKey(url)}`);
        spawn(command, args, { stdio: 'ignore', detached: true }).unref();
        return;
      }
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!stopping) console.error(`Not up after five minutes: open ${url} yourself.`);
}
