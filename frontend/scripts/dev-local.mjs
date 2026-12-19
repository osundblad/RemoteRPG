import { spawn } from 'node:child_process';
import { otherBackend } from './dev-backends.mjs';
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

function start(command, args, cwd, label) {
  const child = spawn(command, args, {
    cwd,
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

const other = await otherBackend();
if (other) {
  console.error(
    `Not starting: ${other}. Stop it first; a second development backend on the same database would delete`,
  );
  console.error('what the first one is using (see README, "Development data").');
  process.exit(1);
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', () => stop());

console.log('Starting backend on http://localhost:8082 and Angular on http://localhost:4200');
start(
  resolve(root, windows ? 'mvnw.cmd' : 'mvnw'),
  ['spring-boot:test-run', '-Dspring-boot.run.arguments=--server.port=8082'],
  root,
  'Backend',
);
start(
  'npm',
  ['run', 'start', '--', '--proxy-config', 'proxy.local.conf.json'],
  frontend,
  'Angular',
);
